import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import express, { type RequestHandler } from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import MonitorController from "../../src/api/controllers/monitorController.ts";
import { handleErrors } from "../../src/api/middleware/handleErrors.ts";
import { buildRouter, type AuthMiddlewareLookup } from "../../src/api/routes/buildRouter.ts";
import { monitorRoutes } from "../../src/api/routes/monitorRoutes.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";

const TEAM_ID = "team-1";
const TAG_ID = "64d000000000000000000001";
const SUMMARIES = [
	{
		groupName: "Websites",
		totalMonitors: 2,
		upMonitors: 1,
		downMonitors: 1,
		pausedMonitors: 0,
		initializingMonitors: 0,
		maintenanceMonitors: 0,
		breachedMonitors: 0,
	},
];

const getMonitorGroupsByTeamId = jest.fn<() => Promise<typeof SUMMARIES>>();
const getMonitorById = jest.fn();

let server: Server;
let base: string;

beforeAll(async () => {
	const asTeamMember: RequestHandler = (req, _res, next) => {
		req.user = { id: "user-1", teamId: TEAM_ID, role: ["user"], email: "ada@example.com" } as never;
		next();
	};
	const middleware: AuthMiddlewareLookup = { jwt: asTeamMember, statusPage: asTeamMember, apiKey: () => [asTeamMember] };
	const controller = new MonitorController({ getMonitorGroupsByTeamId, getMonitorById } as never, {} as never);

	const app = express();
	app.use(`/api/v1${monitorRoutes.prefix}`, buildRouter(monitorRoutes, controller as never, middleware));
	app.use(handleErrors(createMockLogger() as never));

	server = app.listen(0);
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1${monitorRoutes.prefix}`;
});

afterAll(async () => {
	await new Promise((resolve) => server.close(resolve));
});

beforeEach(() => {
	getMonitorGroupsByTeamId.mockReset().mockResolvedValue(SUMMARIES);
	getMonitorById.mockReset();
});

describe("GET /monitors/team/groups", () => {
	it("returns the team's group summaries", async () => {
		const response = await fetch(`${base}/team/groups`);

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ success: true, msg: "Monitor groups retrieved successfully", data: SUMMARIES });
	});

	it("is not read as a monitor id", async () => {
		await fetch(`${base}/team/groups`);

		expect(getMonitorGroupsByTeamId).toHaveBeenCalledTimes(1);
		expect(getMonitorById).not.toHaveBeenCalled();
	});

	it("takes the team from the caller, not from the request", async () => {
		await fetch(`${base}/team/groups?teamId=another-team`);

		expect(getMonitorGroupsByTeamId).toHaveBeenCalledWith(expect.objectContaining({ teamId: TEAM_ID }));
	});

	it("passes the filters to the service", async () => {
		await fetch(`${base}/team/groups?type=http&type=ping&tags=${TAG_ID}&filter=api&field=name`);

		expect(getMonitorGroupsByTeamId).toHaveBeenCalledWith({
			teamId: TEAM_ID,
			type: ["http", "ping"],
			tags: TAG_ID,
			filter: "api",
			field: "name",
		});
	});

	it("passes no filters when none are sent", async () => {
		await fetch(`${base}/team/groups`);

		expect(getMonitorGroupsByTeamId).toHaveBeenCalledWith({ teamId: TEAM_ID, type: undefined, tags: undefined, filter: undefined, field: undefined });
	});

	it("rejects an unknown monitor type without calling the service", async () => {
		const response = await fetch(`${base}/team/groups?type=website`);

		expect(response.status).toBe(400);
		expect(getMonitorGroupsByTeamId).not.toHaveBeenCalled();
	});
});
