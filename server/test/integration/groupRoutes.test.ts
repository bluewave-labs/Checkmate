import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import express, { type RequestHandler } from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import GroupsController from "../../src/api/controllers/groupController.ts";
import { handleErrors } from "../../src/api/middleware/handleErrors.ts";
import { buildRouter, type AuthMiddlewareLookup } from "../../src/api/routes/buildRouter.ts";
import { groupRoutes } from "../../src/api/routes/groupRoutes.ts";
import { groupErrors } from "../../src/domain/groups/group.errors.ts";
import { AppError } from "../../src/utils/AppError.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";

const TEAM_ID = "team-1";
const GROUP_ID = "64f1a2b3c4d5e6f7a8b9c0d1";
const GROUP = { id: GROUP_ID, teamId: TEAM_ID, name: "Websites", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" };

const createGroup = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const getGroup = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const getGroupsByTeamId = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const renameGroup = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const deleteGroup = jest.fn<(...args: unknown[]) => Promise<unknown>>();

let role = "admin";
let server: Server;
let base: string;

beforeAll(async () => {
	const asTeamUser: RequestHandler = (req, _res, next) => {
		req.user = { id: "user-1", teamId: TEAM_ID, role: [role], email: "ada@example.com" } as never;
		next();
	};
	const middleware: AuthMiddlewareLookup = { jwt: asTeamUser, statusPage: asTeamUser, apiKey: () => [asTeamUser] };
	const controller = new GroupsController({ createGroup, getGroup, getGroupsByTeamId, renameGroup, deleteGroup } as never);

	const app = express();
	app.use(express.json());
	app.use(`/api/v1${groupRoutes.prefix}`, buildRouter(groupRoutes, controller as never, middleware));
	app.use(handleErrors(createMockLogger() as never));

	server = app.listen(0);
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1${groupRoutes.prefix}`;
});

afterAll(async () => {
	await new Promise((resolve) => server.close(resolve));
});

beforeEach(() => {
	role = "admin";
	createGroup.mockReset().mockResolvedValue(GROUP);
	getGroup.mockReset().mockResolvedValue(GROUP);
	getGroupsByTeamId.mockReset().mockResolvedValue([GROUP]);
	renameGroup.mockReset().mockResolvedValue(GROUP);
	deleteGroup.mockReset().mockResolvedValue(GROUP);
});

const send = (method: string, path: string, body?: unknown) =>
	fetch(`${base}${path}`, {
		method,
		headers: { "Content-Type": "application/json" },
		body: body === undefined ? undefined : JSON.stringify(body),
	});

describe("POST /groups", () => {
	it("creates a group for the caller's team, with the name trimmed", async () => {
		const response = await send("POST", "/", { name: "  Websites ", teamId: "another-team" });

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ success: true, msg: "Group created successfully", data: GROUP });
		expect(createGroup).toHaveBeenCalledWith(TEAM_ID, "Websites");
	});

	it.each([
		["no name", {}],
		["an empty name", { name: "" }],
		["a name of only spaces", { name: "   " }],
		["a name of 51 characters", { name: "x".repeat(51) }],
		["a name that is not text", { name: 5 }],
	])("rejects %s without calling the service", async (_case, body) => {
		const response = await send("POST", "/", body);

		expect(response.status).toBe(400);
		expect(createGroup).not.toHaveBeenCalled();
	});

	it("accepts a name of 50 characters", async () => {
		const response = await send("POST", "/", { name: "x".repeat(50) });

		expect(response.status).toBe(200);
	});

	it("answers 409 when the name is taken", async () => {
		createGroup.mockRejectedValue(new AppError(groupErrors.nameTaken));

		const response = await send("POST", "/", { name: "Websites" });

		expect(response.status).toBe(409);
	});

	it("refuses a member", async () => {
		role = "user";

		const response = await send("POST", "/", { name: "Websites" });

		expect(response.status).toBe(403);
		expect(createGroup).not.toHaveBeenCalled();
	});
});

describe("GET /groups/team", () => {
	it("lists the caller's team's groups, also for a member", async () => {
		role = "user";

		const response = await send("GET", "/team");

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ success: true, msg: "Groups retrieved successfully", data: [GROUP] });
		expect(getGroupsByTeamId).toHaveBeenCalledWith(TEAM_ID);
	});

	it("is not read as a group id", async () => {
		await send("GET", "/team");

		expect(getGroup).not.toHaveBeenCalled();
	});
});

describe("GET /groups/:id", () => {
	it("returns the group, also for a member", async () => {
		role = "user";

		const response = await send("GET", `/${GROUP_ID}`);

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ success: true, msg: "Group retrieved successfully", data: GROUP });
		expect(getGroup).toHaveBeenCalledWith(GROUP_ID, TEAM_ID);
	});

	it("rejects an id that is not an id", async () => {
		const response = await send("GET", "/not-an-id");

		expect(response.status).toBe(400);
		expect(getGroup).not.toHaveBeenCalled();
	});

	it("answers 404 for a group the team does not have", async () => {
		getGroup.mockRejectedValue(new AppError(groupErrors.notFound));

		const response = await send("GET", `/${GROUP_ID}`);

		expect(response.status).toBe(404);
	});
});

describe("PATCH /groups/:id", () => {
	it("renames the group for the caller's team, with the name trimmed", async () => {
		const response = await send("PATCH", `/${GROUP_ID}`, { name: " Sites " });

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ success: true, msg: "Group updated successfully", data: GROUP });
		expect(renameGroup).toHaveBeenCalledWith(GROUP_ID, TEAM_ID, "Sites");
	});

	it.each([
		["no name", {}],
		["an empty name", { name: "" }],
		["a name of 51 characters", { name: "x".repeat(51) }],
	])("rejects %s without calling the service", async (_case, body) => {
		const response = await send("PATCH", `/${GROUP_ID}`, body);

		expect(response.status).toBe(400);
		expect(renameGroup).not.toHaveBeenCalled();
	});

	it("answers 409 when the name is taken", async () => {
		renameGroup.mockRejectedValue(new AppError(groupErrors.nameTaken));

		const response = await send("PATCH", `/${GROUP_ID}`, { name: "Websites" });

		expect(response.status).toBe(409);
	});

	it("refuses a member", async () => {
		role = "user";

		const response = await send("PATCH", `/${GROUP_ID}`, { name: "Sites" });

		expect(response.status).toBe(403);
		expect(renameGroup).not.toHaveBeenCalled();
	});
});

describe("DELETE /groups/:id", () => {
	it("deletes the group for the caller's team", async () => {
		const response = await send("DELETE", `/${GROUP_ID}`);

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ success: true, msg: "Group deleted successfully" });
		expect(deleteGroup).toHaveBeenCalledWith(GROUP_ID, TEAM_ID);
	});

	it("rejects an id that is not an id", async () => {
		const response = await send("DELETE", "/not-an-id");

		expect(response.status).toBe(400);
		expect(deleteGroup).not.toHaveBeenCalled();
	});

	it("answers 404 for a group the team does not have", async () => {
		deleteGroup.mockRejectedValue(new AppError(groupErrors.notFound));

		const response = await send("DELETE", `/${GROUP_ID}`);

		expect(response.status).toBe(404);
	});

	it("refuses a member", async () => {
		role = "user";

		const response = await send("DELETE", `/${GROUP_ID}`);

		expect(response.status).toBe(403);
		expect(deleteGroup).not.toHaveBeenCalled();
	});
});
