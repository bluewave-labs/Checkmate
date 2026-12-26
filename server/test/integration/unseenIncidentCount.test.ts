import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import express from "express";
import nodeCrypto from "node:crypto";
import type { AddressInfo } from "node:net";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import AuthController from "../../src/api/controllers/authController.ts";
import IncidentController from "../../src/api/controllers/incidentController.ts";
import { handleErrors } from "../../src/api/middleware/handleErrors.ts";
import { createVerifyApiKey } from "../../src/api/middleware/verifyApiKey.ts";
import { createVerifyJWT } from "../../src/api/middleware/verifyJWT.ts";
import { authRoutes } from "../../src/api/routes/authRoutes.ts";
import { buildRouter } from "../../src/api/routes/buildRouter.ts";
import { incidentRoutes } from "../../src/api/routes/incidentRoutes.ts";
import { ApiKeyModel } from "../../src/domain/api-keys/api-key.model.ts";
import MongoApiKeysRepository from "../../src/domain/api-keys/api-key.repository.mongo.ts";
import { ApiKeysService } from "../../src/domain/api-keys/api-key.service.ts";
import { IncidentModel } from "../../src/domain/incidents/incident.model.ts";
import MongoIncidentsRepository from "../../src/domain/incidents/incident.repository.mongo.ts";
import { IncidentService } from "../../src/domain/incidents/incident.service.ts";
import { UserModel } from "../../src/domain/users/user.model.ts";
import MongoUsersRepository from "../../src/domain/users/user.repository.mongo.ts";
import { UserService } from "../../src/domain/users/user.service.ts";
import { EncryptionService } from "../../src/service/encryption/encryptionService.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";
import { createSessionUsers } from "../helpers/createSessionUsers.ts";

const JWT_SECRET = "test-jwt-secret";
const sessionUsers = createSessionUsers(JWT_SECRET);
const HOUR = 3_600_000;
const teamId = new mongoose.Types.ObjectId();
const otherTeamId = new mongoose.Types.ObjectId();
const monitorId = new mongoose.Types.ObjectId();
const SEEN_AT = new Date("2026-12-01T12:00:00.000Z");
const before = (hours: number) => new Date(SEEN_AT.getTime() - hours * HOUR);
const after = (hours: number) => new Date(SEEN_AT.getTime() + hours * HOUR);

let mongod: MongoMemoryServer;
let base: string;
let close: () => Promise<void>;
let apiKeys: ApiKeysService;

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
	await Promise.all([ApiKeyModel.init(), UserModel.init(), IncidentModel.init()]);

	const logger = createMockLogger();
	const usersRepository = new MongoUsersRepository();
	apiKeys = new ApiKeysService(new MongoApiKeysRepository(), new EncryptionService([], logger, nodeCrypto));
	const incidentService = new IncidentService(logger, new MongoIncidentsRepository(), {} as never, usersRepository, {} as never);
	const userService = new UserService({ logger, usersRepository } as never);
	const verifyJWT = createVerifyJWT({ getSettings: () => ({ jwtSecret: JWT_SECRET }) } as never, sessionUsers.repository);
	const verifyApiKey = createVerifyApiKey(apiKeys, verifyJWT);
	const lookup = { jwt: verifyJWT, statusPage: verifyJWT, apiKey: (scope: `${string}:${"read" | "write"}` | null) => [verifyApiKey(scope)] };

	const app = express();
	app.use(express.json());
	app.use("/incidents", buildRouter(incidentRoutes, new IncidentController(incidentService), lookup));
	app.use("/auth", buildRouter(authRoutes, new AuthController(userService), lookup));
	app.use(handleErrors(logger));
	const server = app.listen(0);
	await new Promise((resolve) => server.once("listening", resolve));
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	close = () => new Promise((resolve) => server.close(() => resolve()));
}, 120_000);

afterAll(async () => {
	await close();
	await mongoose.disconnect();
	await mongod.stop();
});

beforeEach(async () => {
	await Promise.all([
		IncidentModel.deleteMany({}),
		UserModel.deleteMany({}),
		ApiKeyModel.deleteMany({}),
		mongoose.connection.collection("monitors").deleteMany({}),
	]);
});

const createUser = async (email: string, notificationsSeenAt?: Date, team = teamId) => {
	const user = await UserModel.create({
		firstName: "Ada",
		lastName: "Lovelace",
		email,
		password: "hashed",
		role: ["user"],
		teamId: team,
		notificationsSeenAt,
	});
	return user._id.toString();
};

const createIncident = async (startTime: Date, endTime: Date | null = null, team = teamId) => {
	await IncidentModel.create({ monitorId, teamId: team, startTime, endTime, status: endTime === null });
};

const session = (id: string, team = teamId) => sessionUsers.sign({ id, teamId: team.toString(), role: ["user"] });

const request = async (method: string, path: string, token: string | null) => {
	const headers: Record<string, string> = {};
	if (token) headers.Authorization = `Bearer ${token}`;
	const response = await fetch(`${base}${path}`, { method, headers });
	return { status: response.status, body: await response.json() };
};

const getCount = (token: string | null) => request("GET", "/incidents/team/unseen-count", token);

describe("GET /incidents/team/unseen-count", () => {
	it("answers zero when nothing has happened since the user last looked", async () => {
		const id = await createUser("ada@example.com", SEEN_AT);
		await createIncident(before(3), before(2));

		const { status, body } = await getCount(session(id));

		expect(status).toBe(200);
		expect(body.data).toEqual({ count: 0 });
	});

	it("counts one for an incident that started since and is still open", async () => {
		const id = await createUser("ada@example.com", SEEN_AT);
		await createIncident(after(1));

		expect((await getCount(session(id))).body.data.count).toBe(1);
	});

	it("counts one for an incident that started before and ended since", async () => {
		const id = await createUser("ada@example.com", SEEN_AT);
		await createIncident(before(1), after(1));

		expect((await getCount(session(id))).body.data.count).toBe(1);
	});

	it("counts an incident that started and ended since once", async () => {
		const id = await createUser("ada@example.com", SEEN_AT);
		await createIncident(after(1), after(2));

		expect((await getCount(session(id))).body.data.count).toBe(1);
	});

	it("counts every incident that started or ended since", async () => {
		const id = await createUser("ada@example.com", SEEN_AT);
		await createIncident(before(5), before(4));
		await createIncident(before(1), after(1));
		await createIncident(after(1), after(2));
		await createIncident(after(3));

		expect((await getCount(session(id))).body.data.count).toBe(3);
	});

	it("does not count an incident that started and ended at the exact time the user last looked", async () => {
		const id = await createUser("ada@example.com", SEEN_AT);
		await createIncident(SEEN_AT, SEEN_AT);

		expect((await getCount(session(id))).body.data.count).toBe(0);
	});

	it("counts nothing from before a new user was created", async () => {
		await createIncident(new Date(Date.now() - 2 * HOUR), new Date(Date.now() - HOUR));
		const id = await createUser("ada@example.com");

		expect((await getCount(session(id))).body.data.count).toBe(0);

		await createIncident(new Date(Date.now() + 1000));
		expect((await getCount(session(id))).body.data.count).toBe(1);
	});

	it("counts from the account's creation for a user with no time stored", async () => {
		const id = await createUser("ada@example.com");
		await UserModel.collection.updateOne({ _id: new mongoose.Types.ObjectId(id) }, { $set: { createdAt: SEEN_AT } });
		await createIncident(before(3), before(2));
		await createIncident(before(1), after(1));
		await createIncident(after(2));

		expect((await getCount(session(id))).body.data.count).toBe(2);
	});

	it("leaves out other teams' incidents", async () => {
		const id = await createUser("ada@example.com", SEEN_AT);
		await createIncident(after(1));
		await createIncident(after(1), after(2), otherTeamId);

		expect((await getCount(session(id))).body.data.count).toBe(1);
	});

	it("uses each user's own time", async () => {
		const early = await createUser("ada@example.com", before(10));
		const late = await createUser("grace@example.com", after(10));
		await createIncident(after(1), after(2));

		expect((await getCount(session(early))).body.data.count).toBe(1);
		expect((await getCount(session(late))).body.data.count).toBe(0);
	});

	it("drops to zero once the user marks notifications as seen, and counts what happens next", async () => {
		const id = await createUser("ada@example.com", SEEN_AT);
		await createIncident(new Date(Date.now() - 2 * HOUR), new Date(Date.now() - HOUR));
		expect((await getCount(session(id))).body.data.count).toBe(1);

		const marked = await request("POST", "/auth/user/notifications-seen", session(id));
		expect(marked.status).toBe(200);
		expect((await getCount(session(id))).body.data.count).toBe(0);

		await createIncident(new Date(Date.now() + 1000));
		expect((await getCount(session(id))).body.data.count).toBe(1);
	});

	it("answers 403 for an API key, even one that can read incidents", async () => {
		const id = await createUser("ada@example.com", SEEN_AT);
		const { key } = await apiKeys.createApiKey({ teamId: teamId.toString(), userId: id, name: "Home Assistant", scopes: ["*:read", "*:write"] });

		expect((await getCount(key)).status).toBe(403);
	});

	it("answers 401 without a token", async () => {
		expect((await getCount(null)).status).toBe(401);
	});

	it("answers 404 when the user no longer exists", async () => {
		expect((await getCount(session(new mongoose.Types.ObjectId().toString()))).status).toBe(404);
	});

	it("is not read as an incident id", async () => {
		const id = await createUser("ada@example.com", SEEN_AT);

		const { body } = await getCount(session(id));

		expect(body.msg).toBe("Unseen incident count retrieved successfully");
	});
});

const getUnseen = (token: string | null) => request("GET", "/incidents/team/unseen", token);
const DAY = 24 * HOUR;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY);
const getRecent = (token: string | null, days: string) => request("GET", `/incidents/team/unseen?days=${days}`, token);
const startTimes = (body: { data: { startTime: string }[] }) => body.data.map((incident) => incident.startTime);

describe("GET /incidents/team/unseen", () => {
	it("returns an empty list when nothing has happened since the user last looked", async () => {
		const id = await createUser("ada@example.com", SEEN_AT);
		await createIncident(before(3), before(2));
		await createIncident(SEEN_AT, SEEN_AT);

		const { status, body } = await getUnseen(session(id));

		expect(status).toBe(200);
		expect(body.msg).toBe("Unseen incidents retrieved successfully");
		expect(body.data).toEqual([]);
	});

	it("returns each incident that started or ended since, once", async () => {
		const id = await createUser("ada@example.com", SEEN_AT);
		await createIncident(before(5), before(4));
		await createIncident(before(1), after(1));
		await createIncident(after(1), after(2));
		await createIncident(after(3));

		const { body } = await getUnseen(session(id));

		expect(startTimes(body).sort()).toEqual([before(1).toISOString(), after(1).toISOString(), after(3).toISOString()]);
	});

	it("returns the most recently created incident first", async () => {
		const id = await createUser("ada@example.com", SEEN_AT);
		await createIncident(after(2));
		await new Promise((resolve) => setTimeout(resolve, 5));
		await createIncident(after(1));

		expect(startTimes((await getUnseen(session(id))).body)).toEqual([after(1).toISOString(), after(2).toISOString()]);
	});

	it("returns each incident with its monitor's name and its times as ISO strings", async () => {
		const id = await createUser("ada@example.com", SEEN_AT);
		await mongoose.connection.collection("monitors").insertOne({ _id: monitorId, name: "Marketing site" });
		await createIncident(before(1), after(1));

		const { body } = await getUnseen(session(id));

		expect(body.data).toHaveLength(1);
		expect(body.data[0]).toMatchObject({
			id: expect.any(String),
			monitorId: monitorId.toString(),
			monitorName: "Marketing site",
			status: false,
			startTime: before(1).toISOString(),
			endTime: after(1).toISOString(),
		});
	});

	it("returns a null monitor name when the monitor no longer exists", async () => {
		const id = await createUser("ada@example.com", SEEN_AT);
		await createIncident(after(1));

		expect((await getUnseen(session(id))).body.data[0].monitorName).toBeNull();
	});

	it("returns every unseen incident, however many there are", async () => {
		const id = await createUser("ada@example.com", SEEN_AT);
		await IncidentModel.insertMany(Array.from({ length: 120 }, (_, index) => ({ monitorId, teamId, startTime: after(index + 1), status: true })));

		expect((await getUnseen(session(id))).body.data).toHaveLength(120);
	});

	it("leaves out other teams' incidents", async () => {
		const id = await createUser("ada@example.com", SEEN_AT);
		await createIncident(after(1));
		await createIncident(after(2), null, otherTeamId);

		expect(startTimes((await getUnseen(session(id))).body)).toEqual([after(1).toISOString()]);
	});

	it("uses each user's own time", async () => {
		const early = await createUser("ada@example.com", before(10));
		const late = await createUser("grace@example.com", after(10));
		await createIncident(after(1), after(2));

		expect((await getUnseen(session(early))).body.data).toHaveLength(1);
		expect((await getUnseen(session(late))).body.data).toEqual([]);
	});

	it("is empty once the user marks notifications as seen, and lists what happens next", async () => {
		const id = await createUser("ada@example.com", SEEN_AT);
		await createIncident(new Date(Date.now() - 2 * HOUR), new Date(Date.now() - HOUR));
		expect((await getUnseen(session(id))).body.data).toHaveLength(1);

		await request("POST", "/auth/user/notifications-seen", session(id));
		expect((await getUnseen(session(id))).body.data).toEqual([]);

		const next = new Date(Date.now() + 1000);
		await createIncident(next);
		expect(startTimes((await getUnseen(session(id))).body)).toEqual([next.toISOString()]);
	});

	it("lists as many incidents as the count reports", async () => {
		const id = await createUser("ada@example.com", SEEN_AT);
		await createIncident(before(5), before(4));
		await createIncident(before(1), after(1));
		await createIncident(after(1), after(2));
		await createIncident(after(3));

		const { body } = await getUnseen(session(id));

		expect(body.data).toHaveLength((await getCount(session(id))).body.data.count);
		expect(body.data).toHaveLength(3);
	});

	it("answers 403 for an API key, even one that can read incidents", async () => {
		const id = await createUser("ada@example.com", SEEN_AT);
		const { key } = await apiKeys.createApiKey({ teamId: teamId.toString(), userId: id, name: "Home Assistant", scopes: ["*:read", "*:write"] });

		expect((await getUnseen(key)).status).toBe(403);
	});

	it("answers 401 without a token", async () => {
		expect((await getUnseen(null)).status).toBe(401);
	});

	it("answers 404 when the user no longer exists", async () => {
		expect((await getUnseen(session(new mongoose.Types.ObjectId().toString()))).status).toBe(404);
	});
});

describe("GET /incidents/team/unseen?days=", () => {
	it("returns incidents from that many days back, including ones the user has already seen", async () => {
		const id = await createUser("ada@example.com", new Date());
		const threeDaysAgo = daysAgo(3);
		const yesterday = daysAgo(1);
		await createIncident(daysAgo(10), daysAgo(9));
		await createIncident(threeDaysAgo, daysAgo(2));
		await createIncident(yesterday);

		const { status, body } = await getRecent(session(id), "7");

		expect(status).toBe(200);
		expect(startTimes(body).sort()).toEqual([threeDaysAgo.toISOString(), yesterday.toISOString()]);
		expect((await getUnseen(session(id))).body.data).toEqual([]);
	});

	it("includes an incident that started before the window and ended inside it", async () => {
		const id = await createUser("ada@example.com", new Date());
		await createIncident(daysAgo(10), daysAgo(2));

		expect((await getRecent(session(id), "7")).body.data).toHaveLength(1);
	});

	it("uses the number of days asked for", async () => {
		const id = await createUser("ada@example.com", new Date());
		await createIncident(daysAgo(3), daysAgo(2.5));

		expect((await getRecent(session(id), "2")).body.data).toEqual([]);
		expect((await getRecent(session(id), "30")).body.data).toHaveLength(1);
	});

	it("leaves the user's seen time and count unchanged", async () => {
		const id = await createUser("ada@example.com", SEEN_AT);
		await createIncident(daysAgo(1));

		await getRecent(session(id), "7");

		const stored = await UserModel.findById(id).lean();
		expect(stored?.notificationsSeenAt?.toISOString()).toBe(SEEN_AT.toISOString());
		expect((await getCount(session(id))).body.data.count).toBe(1);
	});

	it("leaves out other teams' incidents", async () => {
		const id = await createUser("ada@example.com", new Date());
		await createIncident(daysAgo(1));
		await createIncident(daysAgo(1), null, otherTeamId);

		expect((await getRecent(session(id), "7")).body.data).toHaveLength(1);
	});

	it.each(["0", "31", "-1", "1.5", "abc"])("answers 400 for %s days", async (days) => {
		const id = await createUser("ada@example.com", SEEN_AT);

		expect((await getRecent(session(id), days)).status).toBe(400);
	});

	it("answers 403 for an API key", async () => {
		const id = await createUser("ada@example.com", SEEN_AT);
		const { key } = await apiKeys.createApiKey({ teamId: teamId.toString(), userId: id, name: "Home Assistant", scopes: ["*:read", "*:write"] });

		expect((await getRecent(key, "7")).status).toBe(403);
	});

	it("answers 401 without a token", async () => {
		expect((await getRecent(null, "7")).status).toBe(401);
	});
});

describe("incident indexes", () => {
	it("has an index for counting a team's incidents by end time", async () => {
		const indexes = await IncidentModel.collection.indexes();

		expect(indexes.map((index) => index.key)).toContainEqual({ teamId: 1, endTime: -1 });
	});
});
