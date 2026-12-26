import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import express from "express";
import nodeCrypto from "node:crypto";
import type { AddressInfo } from "node:net";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import ApiKeysController from "../../src/api/controllers/apiKeyController.ts";
import { handleErrors } from "../../src/api/middleware/handleErrors.ts";
import { createVerifyApiKey } from "../../src/api/middleware/verifyApiKey.ts";
import { createVerifyJWT } from "../../src/api/middleware/verifyJWT.ts";
import { apiKeyRoutes } from "../../src/api/routes/apiKeyRoutes.ts";
import { buildRouter } from "../../src/api/routes/buildRouter.ts";
import { ApiKeyModel } from "../../src/domain/api-keys/api-key.model.ts";
import MongoApiKeysRepository from "../../src/domain/api-keys/api-key.repository.mongo.ts";
import { ApiKeysService } from "../../src/domain/api-keys/api-key.service.ts";
import { EncryptionService } from "../../src/service/encryption/encryptionService.ts";
import { APP_VERSION } from "../../src/utils/appVersion.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";
import { createSessionUsers } from "../helpers/createSessionUsers.ts";

const JWT_SECRET = "test-jwt-secret";
const sessionUsers = createSessionUsers(JWT_SECRET);
const teamId = new mongoose.Types.ObjectId().toString();
const otherTeamId = new mongoose.Types.ObjectId().toString();
const userId = new mongoose.Types.ObjectId().toString();

let mongod: MongoMemoryServer;
let base: string;
let close: () => Promise<void>;
let service: ApiKeysService;

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
	await ApiKeyModel.init();

	const logger = createMockLogger();
	service = new ApiKeysService(new MongoApiKeysRepository(), new EncryptionService([], logger, nodeCrypto));
	const verifyJWT = createVerifyJWT({ getSettings: () => ({ jwtSecret: JWT_SECRET }) } as never, sessionUsers.repository);
	const verifyApiKey = createVerifyApiKey(service, verifyJWT);
	const lookup = { jwt: verifyJWT, statusPage: verifyJWT, apiKey: (scope: `${string}:${"read" | "write"}` | null) => [verifyApiKey(scope)] };

	const app = express();
	app.use(express.json());
	app.use("/api-keys", buildRouter(apiKeyRoutes, new ApiKeysController(service), lookup));
	app.use(handleErrors(logger));
	const server = app.listen(0);
	await new Promise((resolve) => server.once("listening", resolve));
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api-keys`;
	close = () => new Promise((resolve) => server.close(() => resolve()));
}, 120_000);

afterAll(async () => {
	await close();
	await mongoose.disconnect();
	await mongod.stop();
});

beforeEach(async () => {
	await ApiKeyModel.deleteMany({});
});

const session = (role: string, team = teamId) => sessionUsers.sign({ id: userId, teamId: team, role: [role] });

const call = async (method: string, path: string, token: string, body?: unknown) => {
	const response = await fetch(`${base}${path}`, {
		method,
		headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	return { status: response.status, body: await response.json() };
};

const validBody = { name: "Home Assistant", scopes: ["*:read"] };

describe("API key endpoints", () => {
	it("creates a key for the caller's team and returns it once", async () => {
		const { status, body } = await call("POST", "/", session("admin"), validBody);

		expect(status).toBe(200);
		expect(body.data.key).toMatch(/^ckm_/);
		expect(body.data.apiKey).toMatchObject({ teamId, createdBy: userId, name: "Home Assistant", scopes: ["*:read"] });
		expect(JSON.stringify(body.data.apiKey)).not.toMatch(/secretHash/);
		await expect(service.authenticate(body.data.key)).resolves.toMatchObject({ id: body.data.apiKey.id });
	});

	it.each([
		[["*:read"], "user"],
		[["monitors:read", "incidents:read"], "user"],
		[["*:read", "*:write"], "admin"],
		[["incidents:write"], "admin"],
	])("works the role out from the scopes %j when none is sent: %s", async (scopes, role) => {
		const { body } = await call("POST", "/", session("admin"), { name: "Script", scopes });

		expect(body.data.apiKey.role).toBe(role);
	});

	it.each([
		["admin", ["*:read"]],
		["user", ["*:read", "*:write"]],
	])("stores an explicit role %s whatever the scopes", async (role, scopes) => {
		const { status, body } = await call("POST", "/", session("admin"), { name: "Script", role, scopes });

		expect(status).toBe(200);
		expect(body.data.apiKey).toMatchObject({ role, scopes });
	});

	it.each([["superadmin"], ["demo"], ["owner"], [""]])("rejects the role %j", async (role) => {
		const { status } = await call("POST", "/", session("admin"), { ...validBody, role });

		expect(status).toBe(400);
		expect(await ApiKeyModel.countDocuments({})).toBe(0);
	});

	it("returns each key's role in the list", async () => {
		await call("POST", "/", session("admin"), { name: "Reader", scopes: ["*:read"] });
		await call("POST", "/", session("admin"), { name: "Writer", scopes: ["*:read", "*:write"] });

		const { body } = await call("GET", "/", session("admin"));

		const roles = Object.fromEntries(body.data.map((key: { name: string; role: string }) => [key.name, key.role]));
		expect(roles).toEqual({ Reader: "user", Writer: "admin" });
	});

	it("lists the team's keys without a key or a hash, and no other team's", async () => {
		const created = await call("POST", "/", session("admin"), validBody);
		await call("POST", "/", session("admin", otherTeamId), { ...validBody, name: "Other team" });

		const { status, body } = await call("GET", "/", session("admin"));

		expect(status).toBe(200);
		expect(body.data.map((key: { name: string }) => key.name)).toEqual(["Home Assistant"]);
		expect(JSON.stringify(body.data)).not.toMatch(/secretHash/);
		expect(JSON.stringify(body.data)).not.toContain(created.body.data.key);
	});

	it("deletes a key, which then stops authenticating", async () => {
		const created = await call("POST", "/", session("admin"), validBody);

		const { status } = await call("DELETE", `/${created.body.data.apiKey.id}`, session("admin"));

		expect(status).toBe(200);
		await expect(service.authenticate(created.body.data.key)).resolves.toBeNull();
	});

	it("answers 404 when deleting another team's key, and leaves it working", async () => {
		const created = await call("POST", "/", session("admin", otherTeamId), validBody);

		const { status } = await call("DELETE", `/${created.body.data.apiKey.id}`, session("admin"));

		expect(status).toBe(404);
		await expect(service.authenticate(created.body.data.key)).resolves.not.toBeNull();
	});

	it.each([
		["a member who is not an admin", () => session("user")],
		[
			"an API key, even one that can write",
			async () => (await service.createApiKey({ teamId, userId, name: "k", scopes: ["*:read", "*:write"] })).key,
		],
	])("answers 403 on every endpoint for %s", async (_label, makeToken) => {
		const token = await makeToken();

		expect((await call("POST", "/", token, validBody)).status).toBe(403);
		expect((await call("GET", "/", token)).status).toBe(403);
		expect((await call("DELETE", `/${new mongoose.Types.ObjectId().toString()}`, token)).status).toBe(403);
	});

	it.each([
		["no name", { scopes: ["*:read"] }],
		["a blank name", { name: "  ", scopes: ["*:read"] }],
		["no scopes", { name: "Key", scopes: [] }],
		["a scope with an unknown action", { name: "Key", scopes: ["monitors:delete"] }],
		["an expiry in the past", { ...validBody, expiresAt: "2020-01-01T00:00:00.000Z" }],
		["an expiry that is not a date", { ...validBody, expiresAt: "tomorrow" }],
	])("answers 400 and creates nothing for %s", async (_label, body) => {
		const { status } = await call("POST", "/", session("admin"), body);

		expect(status).toBe(400);
		expect(await ApiKeyModel.countDocuments({})).toBe(0);
	});

	it("stores a future expiry", async () => {
		const expiresAt = new Date(Date.now() + 86_400_000).toISOString();

		const { body } = await call("POST", "/", session("admin"), { ...validBody, expiresAt });

		expect(body.data.apiKey.expiresAt).toBe(expiresAt);
	});
});

describe("GET /api-keys/current", () => {
	it("describes the key making the request and reports the server version", async () => {
		const { key } = await service.createApiKey({ teamId, userId, name: "Home Assistant", scopes: ["*:read"] });

		const { status, body } = await call("GET", "/current", key);

		expect(status).toBe(200);
		expect(body.data).toEqual({ version: APP_VERSION, teamId, name: "Home Assistant", role: "user", scopes: ["*:read"] });
		expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+/);
	});

	it("reports an admin key's role", async () => {
		const { key } = await service.createApiKey({ teamId, userId, name: "Admin reader", role: "admin", scopes: ["*:read"] });

		const { body } = await call("GET", "/current", key);

		expect(body.data.role).toBe("admin");
	});

	it("answers a key whatever its scopes", async () => {
		const { key } = await service.createApiKey({ teamId, userId, name: "Incidents only", scopes: ["incidents:read"] });

		const { status, body } = await call("GET", "/current", key);

		expect(status).toBe(200);
		expect(body.data.scopes).toEqual(["incidents:read"]);
	});

	it("answers 403 for a session, which has no key to describe", async () => {
		expect((await call("GET", "/current", session("admin"))).status).toBe(403);
	});

	it("answers 401 for a key that does not authenticate", async () => {
		expect((await call("GET", "/current", `ckm_${"a".repeat(12)}_${"b".repeat(43)}`)).status).toBe(401);
	});
});
