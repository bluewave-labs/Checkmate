import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import express from "express";
import nodeCrypto from "node:crypto";
import type { AddressInfo } from "node:net";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import NotificationController from "../../src/api/controllers/notificationController.ts";
import { handleErrors } from "../../src/api/middleware/handleErrors.ts";
import { createVerifyApiKey } from "../../src/api/middleware/verifyApiKey.ts";
import { createVerifyJWT } from "../../src/api/middleware/verifyJWT.ts";
import { buildRouter } from "../../src/api/routes/buildRouter.ts";
import { notificationRoutes } from "../../src/api/routes/notificationRoutes.ts";
import { ApiKeyModel } from "../../src/domain/api-keys/api-key.model.ts";
import MongoApiKeysRepository from "../../src/domain/api-keys/api-key.repository.mongo.ts";
import { ApiKeysService } from "../../src/domain/api-keys/api-key.service.ts";
import { NotificationModel } from "../../src/domain/notifications/notification.model.ts";
import MongoNotificationsRepository from "../../src/domain/notifications/notification.repository.mongo.ts";
import { NotificationsService } from "../../src/domain/notifications/notification.service.ts";
import { NotificationChannels } from "../../src/domain/notifications/notification.type.ts";
import { EncryptionService } from "../../src/service/encryption/encryptionService.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";
import { createSessionUsers } from "../helpers/createSessionUsers.ts";

const JWT_SECRET = "test-jwt-secret";
const sessionUsers = createSessionUsers(JWT_SECRET);
const teamId = new mongoose.Types.ObjectId().toString();
const otherTeamId = new mongoose.Types.ObjectId().toString();
const userId = new mongoose.Types.ObjectId().toString();
const monitorId = new mongoose.Types.ObjectId().toString();
const SECRET_FIELDS = ["accessToken", "webhookUrl", "topic"];
const SLACK = { type: "slack", notificationName: "#alerts", webhookUrl: "https://hooks.example.com/services/T000/B000" };
const TELEGRAM = { type: "telegram", notificationName: "Telegram", address: "-100", accessToken: "bot-token" };

let mongod: MongoMemoryServer;
let base: string;
let close: () => Promise<void>;
let apiKeys: ApiKeysService;

const sendTestAlert = jest.fn<() => Promise<boolean>>();
const findMonitorById = jest.fn<() => Promise<unknown>>();

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
	await ApiKeyModel.init();

	const logger = createMockLogger();
	apiKeys = new ApiKeysService(new MongoApiKeysRepository(), new EncryptionService([], logger, nodeCrypto));
	const verifyJWT = createVerifyJWT({ getSettings: () => ({ jwtSecret: JWT_SECRET }) } as never, sessionUsers.repository);
	const verifyApiKey = createVerifyApiKey(apiKeys, verifyJWT);
	const lookup = { jwt: verifyJWT, statusPage: verifyJWT, apiKey: (scope: `${string}:${"read" | "write"}` | null) => [verifyApiKey(scope)] };

	const providers = Object.fromEntries(NotificationChannels.map((type) => [type, { sendMessage: jest.fn(), sendTestAlert }]));
	const notificationsService = new NotificationsService({
		notificationsRepository: new MongoNotificationsRepository(),
		monitorsRepository: { removeNotificationFromMonitors: jest.fn() },
		providers,
		settingsService: { getSettings: () => ({ clientHost: "https://app.example.com" }) },
		logger,
		notificationMessageBuilder: { buildMessage: jest.fn() },
	} as never);

	const app = express();
	app.use(express.json());
	app.use(
		"/notifications",
		buildRouter(notificationRoutes, new NotificationController(notificationsService, { findById: findMonitorById } as never), lookup)
	);
	app.use(handleErrors(logger));
	const server = app.listen(0);
	await new Promise((resolve) => server.once("listening", resolve));
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/notifications`;
	close = () => new Promise((resolve) => server.close(() => resolve()));
}, 120_000);

afterAll(async () => {
	await close();
	await mongoose.disconnect();
	await mongod.stop();
});

beforeEach(async () => {
	await ApiKeyModel.deleteMany({});
	await NotificationModel.deleteMany({});
	jest.resetAllMocks();
	sendTestAlert.mockResolvedValue(true);
	findMonitorById.mockResolvedValue({ id: monitorId, notifications: [] });
});

const session = (role: string, team = teamId) => sessionUsers.sign({ id: userId, teamId: team, role: [role] });

const createKey = async (scopes: string[], team = teamId) => {
	const { key } = await apiKeys.createApiKey({ teamId: team, userId, name: "Agent", scopes });
	return key;
};

const call = async (method: string, path: string, token: string, body?: unknown) => {
	const response = await fetch(`${base}${path}`, {
		method,
		headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	return { status: response.status, body: await response.json() };
};

const createChannel = async (channel: Record<string, unknown> = SLACK, team = teamId) => {
	const { body } = await call("POST", "/", session("admin", team), channel);
	return body.data as { id: string };
};

const writeCalls = (id: string): [string, string, unknown?][] => [
	["POST", "/", SLACK],
	["PATCH", `/${id}`, { type: "slack", notificationName: "Renamed" }],
	["DELETE", `/${id}`],
	["POST", "/test", { id, type: "slack" }],
	["POST", "/test/all", { monitorId }],
];

describe("notification routes with an API key", () => {
	it("lets a key with notifications:read list channels, without their credentials", async () => {
		await createChannel(SLACK);
		await createChannel(TELEGRAM);
		const key = await createKey(["notifications:read"]);

		const { status, body } = await call("GET", "/team", key);

		expect(status).toBe(200);
		expect(body.data.map((channel: { notificationName: string }) => channel.notificationName).sort()).toEqual(["#alerts", "Telegram"]);
		for (const channel of body.data) {
			for (const field of SECRET_FIELDS) expect(channel).not.toHaveProperty(field);
		}
		expect(JSON.stringify(body)).not.toContain("bot-token");
		expect(JSON.stringify(body)).not.toContain("hooks.example.com");
	});

	it("lets a key with notifications:read get one channel, with its flags and without its credentials", async () => {
		const created = await createChannel(TELEGRAM);
		const key = await createKey(["notifications:read"]);

		const { status, body } = await call("GET", `/${created.id}`, key);

		expect(status).toBe(200);
		expect(body.data).toMatchObject({ type: "telegram", address: "-100", accessTokenSet: true, webhookUrlSet: false, topicSet: false });
		for (const field of SECRET_FIELDS) expect(body.data).not.toHaveProperty(field);
	});

	it("lets a read-only key from Settings read channels", async () => {
		await createChannel();
		const key = await createKey(["*:read"]);

		const { status, body } = await call("GET", "/team", key);

		expect(status).toBe(200);
		expect(body.data).toHaveLength(1);
	});

	it("refuses a key with notifications:read on every route that changes or sends", async () => {
		const created = await createChannel();
		const key = await createKey(["notifications:read"]);

		for (const [method, path, body] of writeCalls(created.id)) {
			const { status } = await call(method, path, key, body);
			expect([method, path, status]).toEqual([method, path, 403]);
		}
		expect(sendTestAlert).not.toHaveBeenCalled();
		expect(await NotificationModel.countDocuments({})).toBe(1);
	});

	it("lets a key with notifications:write and no read scope call the two GET routes, because write includes read", async () => {
		const created = await createChannel();
		const key = await createKey(["notifications:write"]);

		expect((await call("GET", "/team", key)).status).toBe(200);
		expect((await call("GET", `/${created.id}`, key)).status).toBe(200);
	});

	it("refuses a key for another resource on every notification route", async () => {
		const created = await createChannel();
		const key = await createKey(["monitors:read", "monitors:write"]);

		const calls: [string, string, unknown?][] = [["GET", "/team"], ["GET", `/${created.id}`], ...writeCalls(created.id)];
		for (const [method, path, body] of calls) {
			const { status } = await call(method, path, key, body);
			expect([method, path, status]).toEqual([method, path, 403]);
		}
	});

	it("lets a key with notifications:write create, edit, test and delete a channel", async () => {
		const key = await createKey(["notifications:write"]);

		const created = await call("POST", "/", key, SLACK);
		const id = created.body.data.id as string;
		const edited = await call("PATCH", `/${id}`, key, { type: "slack", notificationName: "Renamed" });
		const tested = await call("POST", "/test", key, { id, type: "slack" });
		const deleted = await call("DELETE", `/${id}`, key);

		expect([created.status, edited.status, tested.status, deleted.status]).toEqual([200, 200, 200, 200]);
		expect(edited.body.data.notificationName).toBe("Renamed");
		expect(sendTestAlert).toHaveBeenCalledWith(expect.objectContaining({ webhookUrl: SLACK.webhookUrl }));
		expect(await NotificationModel.countDocuments({})).toBe(0);
	});

	it("creates a channel for the key's team", async () => {
		const key = await createKey(["notifications:write"]);

		const { body } = await call("POST", "/", key, SLACK);

		expect(body.data.teamId).toBe(teamId);
	});

	it("answers 404 for another team's channel, read or written", async () => {
		const theirs = await createChannel(SLACK, otherTeamId);
		const key = await createKey(["notifications:read", "notifications:write"]);

		expect((await call("GET", `/${theirs.id}`, key)).status).toBe(404);
		expect((await call("PATCH", `/${theirs.id}`, key, { type: "slack", notificationName: "Stolen" })).status).toBe(404);
		expect((await call("POST", "/test", key, { id: theirs.id, type: "slack" })).status).toBe(404);
		expect(sendTestAlert).not.toHaveBeenCalled();
	});

	it("does not list another team's channels", async () => {
		await createChannel(SLACK, otherTeamId);
		const key = await createKey(["notifications:read"]);

		const { body } = await call("GET", "/team", key);

		expect(body.data).toEqual([]);
	});

	it("rejects a key that does not exist", async () => {
		const key = await createKey(["notifications:read"]);
		await ApiKeyModel.deleteMany({});

		expect((await call("GET", "/team", key)).status).toBe(401);
	});
});

describe("notification routes with a session", () => {
	it("still lets an admin reach every route", async () => {
		const created = await createChannel();

		const statuses = [(await call("GET", "/team", session("admin"))).status, (await call("GET", `/${created.id}`, session("admin"))).status];
		for (const [method, path, body] of writeCalls(created.id).filter(([method]) => method !== "DELETE")) {
			statuses.push((await call(method, path, session("admin"), body)).status);
		}
		statuses.push((await call("DELETE", `/${created.id}`, session("admin"))).status);

		expect(statuses.filter((status) => status === 401 || status === 403)).toEqual([]);
	});

	it("still lets a member read and still refuses a member's write", async () => {
		const created = await createChannel();

		expect((await call("GET", "/team", session("user"))).status).toBe(200);
		expect((await call("PATCH", `/${created.id}`, session("user"), { type: "slack", notificationName: "Renamed" })).status).toBe(403);
	});
});
