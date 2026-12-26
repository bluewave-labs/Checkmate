import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import express, { type RequestHandler } from "express";
import nodeCrypto from "node:crypto";
import { readdirSync } from "node:fs";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { handleErrors } from "../../src/api/middleware/handleErrors.ts";
import { apiKeyLimiter } from "../../src/api/middleware/rateLimiter.ts";
import { createVerifyApiKey } from "../../src/api/middleware/verifyApiKey.ts";
import { createVerifyJWT } from "../../src/api/middleware/verifyJWT.ts";
import { createVerifyStatusPageAccess } from "../../src/api/middleware/verifyStatusPageAccess.ts";
import { buildRouter, type AuthMiddlewareLookup } from "../../src/api/routes/buildRouter.ts";
import type { RouteDef, RouteTable } from "../../src/api/routes/defineRoutes.ts";
import { ApiKeyModel } from "../../src/domain/api-keys/api-key.model.ts";
import MongoApiKeysRepository from "../../src/domain/api-keys/api-key.repository.mongo.ts";
import { ApiKeysService } from "../../src/domain/api-keys/api-key.service.ts";
import { EncryptionService } from "../../src/service/encryption/encryptionService.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";
import { createSessionUsers } from "../helpers/createSessionUsers.ts";

type Table = RouteTable<Record<string, unknown>>;
type Route = RouteDef<Record<string, unknown>>;
type Case = { label: string; table: Table; route: Route; method: string; url: string };

const JWT_SECRET = "test-jwt-secret";
const sessionUsers = createSessionUsers(JWT_SECRET);
const routesDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../src/api/routes");

let mongod: MongoMemoryServer;
let base: string;
let close: () => Promise<void>;
let cases: Case[] = [];
let service: ApiKeysService;

const teamId = new mongoose.Types.ObjectId().toString();
const userId = new mongoose.Types.ObjectId().toString();

const loadTables = async (): Promise<Table[]> => {
	const files = readdirSync(routesDir)
		.filter((file) => file !== "defineRoutes.ts" && file.endsWith("Routes.ts"))
		.sort();
	return Promise.all(
		files.map(async (file) => {
			const module = (await import(`../../src/api/routes/${file}`)) as Record<string, Table>;
			return Object.values(module)[0];
		})
	);
};

const echo: RequestHandler = (req, res) => {
	res.json({ success: true, msg: "ok", data: { user: req.user, viaApiKey: Boolean(req.apiKey) } });
};
const controller = new Proxy({}, { get: () => echo }) as Record<string, unknown>;

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
	await ApiKeyModel.init();

	const logger = createMockLogger();
	service = new ApiKeysService(new MongoApiKeysRepository(), new EncryptionService([], logger, nodeCrypto));
	const verifyJWT = createVerifyJWT({ getSettings: () => ({ jwtSecret: JWT_SECRET }) } as never, sessionUsers.repository);
	const verifyStatusPageAccess = createVerifyStatusPageAccess({ findByUrl: async () => ({ isPublished: false }) } as never, verifyJWT);
	const verifyApiKey = createVerifyApiKey(service, verifyJWT);
	const authMiddlewareLookup: AuthMiddlewareLookup = {
		jwt: verifyJWT,
		statusPage: verifyStatusPageAccess,
		apiKey: (scope) => [verifyApiKey(scope), apiKeyLimiter],
	};

	const tables = await loadTables();
	const app = express();
	for (const table of tables) {
		app.use(`/api/v1${table.prefix}`, buildRouter(table, controller, authMiddlewareLookup));
	}
	app.use(handleErrors(logger));
	const server = app.listen(0);
	await new Promise((resolve) => server.once("listening", resolve));
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
	close = () => new Promise((resolve) => server.close(() => resolve()));

	cases = tables.flatMap((table) =>
		table.routes.map((route) => {
			const url = `${table.prefix}${route.path}`.replace(/\/$/, "").replace(/:(\w+)/g, "x");
			return { label: `${route.method.toUpperCase()} ${table.prefix}${route.path}`, table, route, method: route.method.toUpperCase(), url };
		})
	);
}, 120_000);

afterAll(async () => {
	await close();
	await mongoose.disconnect();
	await mongod.stop();
});

beforeEach(async () => {
	await ApiKeyModel.deleteMany({});
});

const createKey = async (scopes: string[], overrides: { expiresAt?: string; name?: string; role?: "user" | "admin" } = {}) =>
	service.createApiKey({ teamId, userId, name: overrides.name ?? "Home Assistant", role: overrides.role, scopes, expiresAt: overrides.expiresAt });

const sessionToken = (role: string) => sessionUsers.sign({ id: userId, teamId, role: [role], email: "ada@example.com" });

const call = async ({ method, url }: Pick<Case, "method" | "url">, token?: string) => {
	const response = await fetch(`${base}${url}`, { method, headers: token ? { Authorization: `Bearer ${token}` } : {} });
	return {
		status: response.status,
		body: (await response.json().catch(() => null)) as { data?: { user?: Record<string, unknown>; viaApiKey?: boolean } } | null,
	};
};

const authOf = ({ table, route }: Case) => route.auth ?? table.auth;
const acceptsKey = (c: Case) => authOf(c) === "jwt" && Boolean(c.route.apiKey ?? c.table.apiKey);
const allowsAdmin = ({ route }: Case) => !route.roles || route.roles.includes("admin");
const isPlainRead = ({ route }: Case) => route.method === "get" && !route.roles && !route.scope;
const statusesFor = async (token: string | undefined, subset: Case[]) =>
	Promise.all(subset.map(async (c) => ({ label: c.label, status: (await call(c, token)).status })));
const labelsWhere = (results: { label: string; status: number }[], predicate: (status: number) => boolean) =>
	results.filter((result) => predicate(result.status)).map((result) => `${result.label} -> ${result.status}`);

describe("API key authentication across every route", () => {
	it("finds the routes", () => {
		expect(cases.length).toBeGreaterThan(100);
		expect(cases.filter(acceptsKey).length).toBeGreaterThan(30);
	});

	it("lets a read-only key reach exactly the routes that need a read scope", async () => {
		const { key } = await createKey(["*:read"]);
		const guarded = cases.filter((c) => authOf(c) !== "none");

		const results = await statusesFor(key, guarded);

		const expected = guarded.filter((c) => acceptsKey(c) && isPlainRead(c)).map((c) => c.label);
		expect(results.filter((result) => result.status === 200).map((result) => result.label)).toEqual(expected);
		expect(expected.length).toBeGreaterThan(15);
	});

	it("answers a read-only key with 403 on every other guarded route", async () => {
		const { key } = await createKey(["*:read"]);
		const denied = cases.filter((c) => authOf(c) !== "none" && !(acceptsKey(c) && isPlainRead(c)));

		const results = await statusesFor(key, denied);

		expect(labelsWhere(results, (status) => status !== 403)).toEqual([]);
	});

	it("lets a read and write key reach exactly the opted-in routes an admin may call", async () => {
		const { key } = await createKey(["*:read", "*:write"]);
		const guarded = cases.filter((c) => authOf(c) !== "none");

		const results = await statusesFor(key, guarded);

		const expected = guarded.filter((c) => acceptsKey(c) && allowsAdmin(c)).map((c) => c.label);
		expect(results.filter((result) => result.status === 200).map((result) => result.label)).toEqual(expected);
		expect(labelsWhere(results, (status) => status !== 200 && status !== 403)).toEqual([]);
	});

	it("never lets a key reach a route gated to superadmin only", async () => {
		const { key } = await createKey(["*:read", "*:write"]);
		const superadminOnly = cases.filter((c) => c.route.roles && !c.route.roles.includes("admin"));

		const results = await statusesFor(key, superadminOnly);

		expect(superadminOnly.length).toBeGreaterThan(0);
		expect(labelsWhere(results, (status) => status !== 403)).toEqual([]);
	});

	it("never lets a key reach a session-only table, whatever its scopes", async () => {
		const { key } = await createKey(["*:read", "*:write"]);
		const sessionOnly = cases.filter((c) => authOf(c) !== "none" && !acceptsKey(c));

		const results = await statusesFor(key, sessionOnly);

		expect(sessionOnly.length).toBeGreaterThan(40);
		expect(labelsWhere(results, (status) => status !== 403)).toEqual([]);
	});

	it("limits a key with one resource to that resource and the route any key may call", async () => {
		const { key } = await createKey(["incidents:read"]);
		const guarded = cases.filter((c) => authOf(c) !== "none");

		const results = await statusesFor(key, guarded);

		const reached = results.filter((result) => result.status === 200).map((result) => result.label);
		expect(reached.length).toBeGreaterThan(1);
		expect(reached.filter((label) => !label.includes(" /incidents"))).toEqual(["GET /api-keys/current"]);
	});

	it("leaves an admin session able to call every route its role allows", async () => {
		const guarded = cases.filter((c) => authOf(c) !== "none");

		const results = await statusesFor(sessionToken("admin"), guarded);

		const expected = guarded.filter(allowsAdmin).map((c) => c.label);
		expect(results.filter((result) => result.status === 200).map((result) => result.label)).toEqual(expected);
	});

	it("answers 401 on every guarded route without a token", async () => {
		const guarded = cases.filter((c) => authOf(c) !== "none");

		const results = await statusesFor(undefined, guarded);

		expect(labelsWhere(results, (status) => status !== 401)).toEqual([]);
	});
});

describe("API key authentication", () => {
	const readRoute = { method: "GET", url: "/monitors/team" };
	const writeRoute = { method: "POST", url: "/monitors" };

	it.each([
		[["*:read"], "user"],
		[["*:read", "*:write"], "admin"],
	])("acts with the role its scopes %j gave it, %s, as the user who created the key", async (scopes, role) => {
		const { key } = await createKey(scopes, { name: "Home Assistant" });

		const { status, body } = await call(readRoute, key);

		expect(status).toBe(200);
		expect(body?.data?.viaApiKey).toBe(true);
		expect(body?.data?.user).toEqual({ id: userId, teamId, role: [role], email: "API key: Home Assistant" });
	});

	it("acts with an explicit role", async () => {
		const { key } = await createKey(["*:read"], { role: "admin" });

		const { body } = await call(readRoute, key);

		expect(body?.data?.user?.role).toEqual(["admin"]);
	});

	it("refuses an admin-only change to a user key that holds the write scope, and still lets it read", async () => {
		const { key } = await createKey(["*:read", "*:write"], { role: "user" });

		expect((await call(writeRoute, key)).status).toBe(403);
		expect((await call(readRoute, key)).status).toBe(200);
	});

	it("still lets an admin key with both scopes make an admin-only change", async () => {
		const { key } = await createKey(["*:read", "*:write"], { role: "admin" });

		expect((await call(writeRoute, key)).status).toBe(200);
	});

	describe("an admin-only read", () => {
		const exportRoute = { method: "GET", url: "/monitors/export/json" };

		it.each([[["*:read"]], [["monitors:read"]], [["monitors:write"]], [["*:read", "*:write"]]])(
			"is allowed to an admin key with %j",
			async (scopes) => {
				const { key } = await createKey(scopes, { role: "admin" });

				expect((await call(exportRoute, key)).status).toBe(200);
			}
		);

		it.each([[["*:read"]], [["*:read", "*:write"]]])("is refused to a member key with %j", async (scopes) => {
			const { key } = await createKey(scopes, { role: "user" });

			expect((await call(exportRoute, key)).status).toBe(403);
		});

		it("is refused to an admin key whose scopes are for another resource", async () => {
			const { key } = await createKey(["incidents:read", "incidents:write"], { role: "admin" });

			expect((await call(exportRoute, key)).status).toBe(403);
		});

		it("is still refused to a Read-only key made without a role", async () => {
			const { key } = await createKey(["*:read"]);

			expect((await call(exportRoute, key)).status).toBe(403);
		});
	});

	describe("write includes read", () => {
		const listIncidents = { method: "GET", url: "/incidents/team" };

		it("lets a key with monitors:write alone list monitors", async () => {
			const { key } = await createKey(["monitors:write"]);

			expect((await call(readRoute, key)).status).toBe(200);
		});

		it("does not let a key with monitors:write alone list incidents", async () => {
			const { key } = await createKey(["monitors:write"]);

			expect((await call(listIncidents, key)).status).toBe(403);
		});

		it("does not let a key with monitors:read alone change monitors", async () => {
			const { key } = await createKey(["monitors:read"], { role: "admin" });

			expect((await call(writeRoute, key)).status).toBe(403);
		});
	});

	it("does not mark a session request as an API key request", async () => {
		const { body } = await call(readRoute, sessionToken("user"));

		expect(body?.data?.viaApiKey).toBe(false);
		expect(body?.data?.user).toMatchObject({ id: userId, role: ["user"] });
	});

	it("rejects a write with a read-only key and allows it with a read and write key", async () => {
		const readOnly = await createKey(["*:read"]);
		const readWrite = await createKey(["*:read", "*:write"]);

		expect((await call(writeRoute, readOnly.key)).status).toBe(403);
		expect((await call(writeRoute, readWrite.key)).status).toBe(200);
	});

	it.each([
		["a key that was never issued", () => `ckm_${"a".repeat(12)}_${"b".repeat(43)}`],
		["a prefix with nothing after it", () => "ckm_"],
		["a key cut short", (key: string) => key.slice(0, 20)],
		["a key with the wrong secret", (key: string) => `${key.slice(0, 17)}${"x".repeat(43)}`],
		["a key with one character changed", (key: string) => `${key.slice(0, -1)}${key.endsWith("A") ? "B" : "A"}`],
		["a key with the id of another key", (key: string) => `ckm_${"z".repeat(12)}${key.slice(16)}`],
	])("answers 401 for %s", async (_label, forge) => {
		const { key } = await createKey(["*:read", "*:write"]);

		expect((await call(readRoute, forge(key))).status).toBe(401);
	});

	it("answers 401 once a key has expired", async () => {
		const expired = await createKey(["*:read"], { expiresAt: new Date(Date.now() - 1000).toISOString() });
		const live = await createKey(["*:read"], { expiresAt: new Date(Date.now() + 60_000).toISOString() });

		expect((await call(readRoute, expired.key)).status).toBe(401);
		expect((await call(readRoute, live.key)).status).toBe(200);
	});

	it("answers 401 once a key has been deleted", async () => {
		const { key, apiKey } = await createKey(["*:read"]);
		expect((await call(readRoute, key)).status).toBe(200);

		await service.deleteApiKey(apiKey.id, teamId);

		expect((await call(readRoute, key)).status).toBe(401);
	});

	it("records when a key was last used", async () => {
		const { key, apiKey } = await createKey(["*:read"]);
		const before = Date.now();

		await call(readRoute, key);

		const stored = await ApiKeyModel.findById(apiKey.id).lean();
		expect(stored?.lastUsedAt?.getTime()).toBeGreaterThanOrEqual(before);
		expect(stored?.updatedAt.toISOString()).toBe(apiKey.updatedAt);
	});

	it("does not record a use for a request the key was refused", async () => {
		const { key, apiKey } = await createKey(["*:read"]);

		await call({ method: "GET", url: "/settings" }, key);

		const stored = await ApiKeyModel.findById(apiKey.id).lean();
		expect(stored?.lastUsedAt).toBeUndefined();
	});

	it("limits each key on its own and leaves sessions alone", async () => {
		const busy = await createKey(["*:read"], { name: "busy" });
		const quiet = await createKey(["*:read"], { name: "quiet" });

		const statuses: number[] = [];
		for (let i = 0; i < 301; i++) {
			statuses.push((await call(readRoute, busy.key)).status);
		}

		expect(statuses.slice(0, 300).every((status) => status === 200)).toBe(true);
		expect(statuses[300]).toBe(429);
		expect((await call(readRoute, quiet.key)).status).toBe(200);
		expect((await call(readRoute, sessionToken("admin"))).status).toBe(200);
	}, 60_000);

	it("does not count a request the key was refused against its limit", async () => {
		const { key } = await createKey(["*:read"], { name: "refused" });

		for (let i = 0; i < 301; i++) {
			await call(writeRoute, key);
		}

		expect((await call(readRoute, key)).status).toBe(200);
	}, 60_000);
});
