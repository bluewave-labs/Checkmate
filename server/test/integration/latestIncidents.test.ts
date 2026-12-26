import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import express from "express";
import type { AddressInfo } from "node:net";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import IncidentController from "../../src/api/controllers/incidentController.ts";
import { handleErrors } from "../../src/api/middleware/handleErrors.ts";
import { createVerifyJWT } from "../../src/api/middleware/verifyJWT.ts";
import { buildRouter } from "../../src/api/routes/buildRouter.ts";
import { incidentRoutes } from "../../src/api/routes/incidentRoutes.ts";
import { IncidentModel } from "../../src/domain/incidents/incident.model.ts";
import MongoIncidentsRepository from "../../src/domain/incidents/incident.repository.mongo.ts";
import { IncidentService } from "../../src/domain/incidents/incident.service.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";
import { createSessionUsers } from "../helpers/createSessionUsers.ts";

const JWT_SECRET = "test-jwt-secret";
const sessionUsers = createSessionUsers(JWT_SECRET);
const teamId = new mongoose.Types.ObjectId();
const otherTeamId = new mongoose.Types.ObjectId();
const monitorId = new mongoose.Types.ObjectId();
const START = Date.parse("2026-12-01T00:00:00.000Z");
const MINUTE = 60_000;

let mongod: MongoMemoryServer;
let base: string;
let close: () => Promise<void>;

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());

	const logger = createMockLogger();
	const service = new IncidentService(logger, new MongoIncidentsRepository(), {} as never, {} as never, {} as never);
	const verifyJWT = createVerifyJWT({ getSettings: () => ({ jwtSecret: JWT_SECRET }) } as never, sessionUsers.repository);
	const lookup = { jwt: verifyJWT, statusPage: verifyJWT, apiKey: () => [verifyJWT] };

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
	await Promise.all([IncidentModel.deleteMany({}), mongoose.connection.collection("monitors").deleteMany({})]);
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

const session = (team = teamId) => sessionUsers.sign({ id: new mongoose.Types.ObjectId().toString(), teamId: team.toString(), role: ["user"] });

const get = async (path: string, token: string | null) => {
	const headers: Record<string, string> = {};
	if (token) headers.Authorization = `Bearer ${token}`;
	const response = await fetch(`${base}${path}`, { headers });
	return { status: response.status, body: await response.json() };
};

const messages = (body: { data: { latestIncidents: { message: string }[] } }) => body.data.latestIncidents.map((incident) => incident.message);

describe("GET /incidents/team/summary", () => {
	it("returns the latest incidents newest first, as many as the limit asks for", async () => {
		await seed(12);

		const { status, body } = await get("/team/summary?limit=3", session());

		expect(status).toBe(200);
		expect(messages(body)).toEqual(["incident 11", "incident 10", "incident 9"]);
		expect(body.data.total).toBe(12);
	});

	it("returns 10 latest incidents when no limit is given", async () => {
		await seed(12);

		const { body } = await get("/team/summary", session());

		expect(body.data.latestIncidents).toHaveLength(10);
	});

	it("returns each latest incident with its monitor's name and its times as ISO strings", async () => {
		await seed(1);

		const { body } = await get("/team/summary", session());

		expect(body.data.latestIncidents).toEqual([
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

	it("leaves out other teams' incidents", async () => {
		await seed(2);
		await seed(3, otherTeamId);

		const { body } = await get("/team/summary", session());

		expect(body.data.latestIncidents).toHaveLength(2);
	});
});
