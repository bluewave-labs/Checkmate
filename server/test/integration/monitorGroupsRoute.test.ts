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
const SUMMARIES = [
	{
		group: "Websites",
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
const deleteMonitorGroup = jest.fn<() => Promise<{ updatedCount: number }>>();

let role = "user";

let server: Server;
let base: string;

beforeAll(async () => {
	const asTeamMember: RequestHandler = (req, _res, next) => {
		req.user = { id: "user-1", teamId: TEAM_ID, role: [role], email: "ada@example.com" } as never;
		next();
	};
	const middleware: AuthMiddlewareLookup = { jwt: asTeamMember, statusPage: asTeamMember, apiKey: () => [asTeamMember] };
	const controller = new MonitorController({ getMonitorGroupsByTeamId, getMonitorById, deleteMonitorGroup } as never, {} as never);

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
	deleteMonitorGroup.mockReset().mockResolvedValue({ updatedCount: 2 });
	role = "user";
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
		await fetch(`${base}/team/groups?type=http&type=ping&tags=tag-1&filter=api&field=name`);

		expect(getMonitorGroupsByTeamId).toHaveBeenCalledWith({
			teamId: TEAM_ID,
			type: ["http", "ping"],
			tags: "tag-1",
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

describe("DELETE /monitors/team/groups", () => {
	const deleteGroup = (query: string) => fetch(`${base}/team/groups${query}`, { method: "DELETE" });

	it("deletes the group for an admin and returns how many monitors changed", async () => {
		role = "admin";

		const response = await deleteGroup("?group=Websites");

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ success: true, msg: "Group deleted successfully", data: { updatedCount: 2 } });
		expect(deleteMonitorGroup).toHaveBeenCalledWith({ teamId: TEAM_ID, group: "Websites" });
	});

	it("refuses a member", async () => {
		const response = await deleteGroup("?group=Websites");

		expect(response.status).toBe(403);
		expect(deleteMonitorGroup).not.toHaveBeenCalled();
	});

	it("takes the team from the caller, not from the request", async () => {
		role = "admin";

		await deleteGroup("?group=Websites&teamId=another-team");

		expect(deleteMonitorGroup).toHaveBeenCalledWith({ teamId: TEAM_ID, group: "Websites" });
	});

	it("trims the name and keeps a slash and an ampersand in it", async () => {
		role = "admin";

		await deleteGroup(`?group=${encodeURIComponent("  Web / API & more ")}`);

		expect(deleteMonitorGroup).toHaveBeenCalledWith({ teamId: TEAM_ID, group: "Web / API & more" });
	});

	it.each([
		["no group", ""],
		["an empty group", "?group="],
		["a group of only spaces", "?group=%20%20"],
		["a group of 51 characters", `?group=${"x".repeat(51)}`],
	])("rejects %s without calling the service", async (_case, query) => {
		role = "admin";

		const response = await deleteGroup(query);

		expect(response.status).toBe(400);
		expect(deleteMonitorGroup).not.toHaveBeenCalled();
	});

	it("is not read as deleting a monitor, and leaves the summary route working", async () => {
		role = "admin";

		await deleteGroup("?group=Websites");
		const summary = await fetch(`${base}/team/groups`);

		expect(summary.status).toBe(200);
		expect(getMonitorGroupsByTeamId).toHaveBeenCalledTimes(1);
		expect(deleteMonitorGroup).toHaveBeenCalledTimes(1);
	});
});
