import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import express from "express";
import nodeCrypto from "node:crypto";
import type { AddressInfo } from "node:net";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import DiagnosticController from "../../src/api/controllers/diagnosticController.ts";
import { handleErrors } from "../../src/api/middleware/handleErrors.ts";
import { createVerifyApiKey } from "../../src/api/middleware/verifyApiKey.ts";
import { createVerifyJWT } from "../../src/api/middleware/verifyJWT.ts";
import { buildRouter } from "../../src/api/routes/buildRouter.ts";
import { diagnosticRoutes } from "../../src/api/routes/diagnosticRoutes.ts";
import { ApiKeyModel } from "../../src/domain/api-keys/api-key.model.ts";
import MongoApiKeysRepository from "../../src/domain/api-keys/api-key.repository.mongo.ts";
import { ApiKeysService } from "../../src/domain/api-keys/api-key.service.ts";
import { EncryptionService } from "../../src/service/encryption/encryptionService.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";
import { createSessionUsers } from "../helpers/createSessionUsers.ts";

const JWT_SECRET = "test-jwt-secret";
const sessionUsers = createSessionUsers(JWT_SECRET);
const teamId = new mongoose.Types.ObjectId().toString();
const userId = new mongoose.Types.ObjectId().toString();
const DIAGNOSTICS = { uptimeMs: 60_000, eventLoopDelayMs: 2, mongoStats: { host: "mongo", port: 27017, dbName: "uptime_db", collections: [] } };

let mongod: MongoMemoryServer;
let url: string;
let close: () => Promise<void>;
let apiKeys: ApiKeysService;

const getSystemStats = jest.fn<() => Promise<unknown>>();

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
	await ApiKeyModel.init();

	const logger = createMockLogger();
	apiKeys = new ApiKeysService(new MongoApiKeysRepository(), new EncryptionService([], logger, nodeCrypto));
	const verifyJWT = createVerifyJWT({ getSettings: () => ({ jwtSecret: JWT_SECRET }) } as never, sessionUsers.repository);
	const verifyApiKey = createVerifyApiKey(apiKeys, verifyJWT);
	const lookup = { jwt: verifyJWT, statusPage: verifyJWT, apiKey: (scope: `${string}:${"read" | "write"}` | null) => [verifyApiKey(scope)] };

	const app = express();
	app.use(express.json());
	app.use("/diagnostic", buildRouter(diagnosticRoutes, new DiagnosticController({ getSystemStats } as never), lookup));
	app.use(handleErrors(logger));
	const server = app.listen(0);
	await new Promise((resolve) => server.once("listening", resolve));
	url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/diagnostic/system`;
	close = () => new Promise((resolve) => server.close(() => resolve()));
}, 120_000);

afterAll(async () => {
	await close();
	await mongoose.disconnect();
	await mongod.stop();
});

beforeEach(async () => {
	await ApiKeyModel.deleteMany({});
	jest.resetAllMocks();
	getSystemStats.mockResolvedValue(DIAGNOSTICS);
});

const session = (role: string) => sessionUsers.sign({ id: userId, teamId, role: [role] });

const createKey = async (scopes: string[], role?: "user" | "admin") => {
	const { key } = await apiKeys.createApiKey({ teamId, userId, name: "Agent", role, scopes });
	return key;
};

const call = async (token: string) => {
	const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
	return { status: response.status, body: await response.json() };
};

describe("system diagnostics with an API key", () => {
	it.each([[["diagnostic:write"]], [["*:read", "*:write"]], [["*:write"]]])("returns the diagnostics to a key with %j", async (scopes) => {
		const key = await createKey(scopes);

		const { status, body } = await call(key);

		expect(status).toBe(200);
		expect(body.data).toEqual(DIAGNOSTICS);
	});

	it.each([[["diagnostic:read"]], [["*:read"]]])("returns the diagnostics to an admin key with only %j", async (scopes) => {
		const key = await createKey(scopes, "admin");

		const { status, body } = await call(key);

		expect(status).toBe(200);
		expect(body.data).toEqual(DIAGNOSTICS);
	});

	it.each([[["*:read"]], [["*:read", "*:write"]], [["diagnostic:read"]]])("refuses a member key with %j", async (scopes) => {
		const key = await createKey(scopes, "user");

		const { status } = await call(key);

		expect(status).toBe(403);
		expect(getSystemStats).not.toHaveBeenCalled();
	});

	it.each([[["*:read"]], [["diagnostic:read"]], [["monitors:read", "monitors:write"]]])(
		"refuses a key made without a role that has only %j: a member key, or the wrong resource",
		async (scopes) => {
			const key = await createKey(scopes);

			const { status } = await call(key);

			expect(status).toBe(403);
			expect(getSystemStats).not.toHaveBeenCalled();
		}
	);

	it("rejects a key that does not exist", async () => {
		const key = await createKey(["diagnostic:write"]);
		await ApiKeyModel.deleteMany({});

		expect((await call(key)).status).toBe(401);
		expect(getSystemStats).not.toHaveBeenCalled();
	});
});

describe("system diagnostics with a session", () => {
	it.each([["admin"], ["superadmin"]])("still returns the diagnostics to a signed-in %s", async (role) => {
		const { status, body } = await call(session(role));

		expect(status).toBe(200);
		expect(body.data).toEqual(DIAGNOSTICS);
	});

	it("still refuses a signed-in member", async () => {
		const { status } = await call(session("user"));

		expect(status).toBe(403);
		expect(getSystemStats).not.toHaveBeenCalled();
	});
});
