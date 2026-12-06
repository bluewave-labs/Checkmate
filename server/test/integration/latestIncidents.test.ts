import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import express from "express";
import jwt from "jsonwebtoken";
import nodeCrypto from "node:crypto";
import type { AddressInfo } from "node:net";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import IncidentController from "../../src/api/controllers/incidentController.ts";
import { handleErrors } from "../../src/api/middleware/handleErrors.ts";
import { createVerifyApiKey } from "../../src/api/middleware/verifyApiKey.ts";
import { createVerifyJWT } from "../../src/api/middleware/verifyJWT.ts";
import { buildRouter } from "../../src/api/routes/buildRouter.ts";
import { incidentRoutes } from "../../src/api/routes/incidentRoutes.ts";
import { ApiKeyModel } from "../../src/domain/api-keys/api-key.model.ts";
import MongoApiKeysRepository from "../../src/domain/api-keys/api-key.repository.mongo.ts";
import { ApiKeysService } from "../../src/domain/api-keys/api-key.service.ts";
import { IncidentModel } from "../../src/domain/incidents/incident.model.ts";
import MongoIncidentsRepository from "../../src/domain/incidents/incident.repository.mongo.ts";
import { IncidentService } from "../../src/domain/incidents/incident.service.ts";
import { EncryptionService } from "../../src/service/encryption/encryptionService.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";

const JWT_SECRET = "test-jwt-secret";
const teamId = new mongoose.Types.ObjectId();
const otherTeamId = new mongoose.Types.ObjectId();
const userId = new mongoose.Types.ObjectId().toString();
const monitorId = new mongoose.Types.ObjectId();
const START = Date.parse("2026-12-01T00:00:00.000Z");
const MINUTE = 60_000;

let mongod: MongoMemoryServer;
let base: string;
let close: () => Promise<void>;
let apiKeys: ApiKeysService;

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
	await ApiKeyModel.init();

	const logger = createMockLogger();
	apiKeys = new ApiKeysService(new MongoApiKeysRepository(), new EncryptionService([], logger, nodeCrypto));
	const service = new IncidentService(logger, new MongoIncidentsRepository(), {} as never, {} as never, {} as never);
	const verifyJWT = createVerifyJWT({ getSettings: () => ({ jwtSecret: JWT_SECRET }) } as never);
	const verifyApiKey = createVerifyApiKey(apiKeys, verifyJWT);
	const lookup = { jwt: verifyJWT, statusPage: verifyJWT, apiKey: (scope: `${string}:${"read" | "write"}` | null) => [verifyApiKey(scope)] };

	const app = express();
	app.use(express.json());
	app.use("/incidents", buildRouter(incidentRoutes, new IncidentController(service), lookup));
	app.use(handleErrors(logger));
	const server = app.listen(0);
	await new Promise((resolve) => server.once("listening", resolve));
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/incidents`;
	close = () => new Promise((resolve) => server.close(() => resolve()));
}, 120_000);

afterAll(async () => {
	await close();
	await mongoose.disconnect();
	await mongod.stop();
});

beforeEach(async () => {
	await Promise.all([IncidentModel.deleteMany({}), ApiKeyModel.deleteMany({}), mongoose.connection.collection("monitors").deleteMany({})]);
	await mongoose.connection.collection("monitors").insertOne({ _id: monitorId, name: "Marketing site" });
});

const seed = async (count: number, team = teamId) => {
	const incidents = Array.from({ length: count }, (_, index) => ({
		monitorId,
		teamId: team,
		startTime: new Date(START + index * MINUTE),
		endTime: null,
		status: true,
		message: `incident ${index}`,
		statusCode: 503,
		resolutionType: null,
		createdAt: new Date(START + index * MINUTE),
		updatedAt: new Date(START + index * MINUTE),
	}));
	await IncidentModel.collection.insertMany(incidents);
};

const session = (team = teamId) => jwt.sign({ id: userId, teamId: team.toString(), role: ["user"] }, JWT_SECRET);

const get = async (path: string, token: string | null) => {
	const headers: Record<string, string> = {};
	if (token) headers.Authorization = `Bearer ${token}`;
	const response = await fetch(`${base}${path}`, { headers });
	return { status: response.status, body: await response.json() };
};

const messages = (body: { data: { message: string }[] }) => body.data.map((incident) => incident.message);

describe("GET /incidents/team/latest", () => {
	it("returns the team's incidents newest first", async () => {
		await seed(3);

		const { status, body } = await get("/team/latest", session());

		expect(status).toBe(200);
		expect(messages(body)).toEqual(["incident 2", "incident 1", "incident 0"]);
	});

	it("returns each incident with its monitor's name and its times as ISO strings", async () => {
		await seed(1);

		const { body } = await get("/team/latest", session());

		expect(body.data).toEqual([
			{
				id: expect.any(String),
				monitorId: monitorId.toString(),
				monitorName: "Marketing site",
				status: true,
				startTime: "2026-12-01T00:00:00.000Z",
				endTime: null,
				resolutionType: null,
				message: "incident 0",
				statusCode: 503,
				createdAt: "2026-12-01T00:00:00.000Z",
			},
		]);
	});

	it("returns the end time and resolution of a resolved incident", async () => {
		await seed(1);
		await IncidentModel.updateOne({}, { status: false, endTime: new Date(START + 5 * MINUTE), resolutionType: "automatic" });

		const { body } = await get("/team/latest", session());

		expect(body.data[0]).toMatchObject({ status: false, endTime: "2026-12-01T00:05:00.000Z", resolutionType: "automatic" });
	});

	it("returns a null monitor name when the monitor no longer exists", async () => {
		await seed(1);
		await mongoose.connection.collection("monitors").deleteMany({});

		const { body } = await get("/team/latest", session());

		expect(body.data[0].monitorName).toBeNull();
	});

	it("returns 20 incidents when no limit is given", async () => {
		await seed(25);

		const { body } = await get("/team/latest", session());

		expect(body.data).toHaveLength(20);
		expect(body.data[0].message).toBe("incident 24");
	});

	it("returns as many as the limit asks for", async () => {
		await seed(5);

		const { body } = await get("/team/latest?limit=2", session());

		expect(messages(body)).toEqual(["incident 4", "incident 3"]);
	});

	it("accepts a limit of 50", async () => {
		await seed(55);

		const { status, body } = await get("/team/latest?limit=50", session());

		expect(status).toBe(200);
		expect(body.data).toHaveLength(50);
	});

	it.each(["51", "0", "-1", "abc"])("answers 400 for a limit of %s", async (limit) => {
		const { status } = await get(`/team/latest?limit=${limit}`, session());

		expect(status).toBe(400);
	});

	it("leaves out other teams' incidents", async () => {
		await seed(2);
		await seed(3, otherTeamId);

		const own = await get("/team/latest", session());
		const other = await get("/team/latest", session(otherTeamId));

		expect(own.body.data).toHaveLength(2);
		expect(other.body.data).toHaveLength(3);
	});

	it("returns an empty list for a team with no incidents", async () => {
		const { status, body } = await get("/team/latest", session());

		expect(status).toBe(200);
		expect(body.data).toEqual([]);
	});

	it("answers 401 without a token", async () => {
		const { status } = await get("/team/latest", null);

		expect(status).toBe(401);
	});

	it("answers an API key that can read incidents, for the key's team", async () => {
		await seed(2);
		await seed(1, otherTeamId);
		const { key } = await apiKeys.createApiKey({ teamId: teamId.toString(), userId, name: "Home Assistant", scopes: ["incidents:read"] });

		const { status, body } = await get("/team/latest", key);

		expect(status).toBe(200);
		expect(body.data).toHaveLength(2);
	});

	it("answers 403 for an API key without the incidents scope", async () => {
		const { key } = await apiKeys.createApiKey({ teamId: teamId.toString(), userId, name: "Monitors only", scopes: ["monitors:read"] });

		const { status } = await get("/team/latest", key);

		expect(status).toBe(403);
	});
});

describe("GET /incidents/team/summary", () => {
	it("returns the same latest incidents as the latest endpoint", async () => {
		await seed(12);

		const summary = await get("/team/summary?limit=5", session());
		const latest = await get("/team/latest?limit=5", session());

		expect(summary.status).toBe(200);
		expect(summary.body.data.latestIncidents).toEqual(latest.body.data);
		expect(summary.body.data.total).toBe(12);
	});

	it("returns 10 latest incidents when no limit is given", async () => {
		await seed(12);

		const { body } = await get("/team/summary", session());

		expect(body.data.latestIncidents).toHaveLength(10);
	});
});
