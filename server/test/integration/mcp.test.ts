import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import express from "express";
import jwt from "jsonwebtoken";
import nodeCrypto from "node:crypto";
import type { AddressInfo } from "node:net";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import MonitorController from "../../src/api/controllers/monitorController.ts";
import { collectMcpTools, createMcpRequestHandler } from "../../src/api/mcp/mcpHandler.ts";
import { handleErrors } from "../../src/api/middleware/handleErrors.ts";
import { middlewareErrors } from "../../src/api/middleware/middleware.errors.ts";
import { apiKeyLimiter } from "../../src/api/middleware/rateLimiter.ts";
import { createVerifyMcpApiKey } from "../../src/api/middleware/verifyMcpApiKey.ts";
import { monitorRoutes } from "../../src/api/routes/monitorRoutes.ts";
import { ApiKeyModel } from "../../src/domain/api-keys/api-key.model.ts";
import MongoApiKeysRepository from "../../src/domain/api-keys/api-key.repository.mongo.ts";
import { ApiKeysService } from "../../src/domain/api-keys/api-key.service.ts";
import { monitorErrors } from "../../src/domain/monitors/monitor.errors.ts";
import { EncryptionService } from "../../src/service/encryption/encryptionService.ts";
import { AppError } from "../../src/utils/AppError.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";

type RpcResponse = {
	result?: {
		tools?: {
			name: string;
			description: string;
			inputSchema: { properties?: Record<string, unknown>; required?: string[] };
			annotations?: Record<string, unknown>;
		}[];
		content?: { type: string; text: string }[];
		isError?: boolean;
	};
	error?: { code: number; message: string };
};

const JWT_SECRET = "test-jwt-secret";
const MONITORS = [{ id: "m1", name: "API", type: "http" }];
const STATUSES = [{ id: "m1", status: "up", uptimePercentage: 99.9, avgResponseTime: 120 }];
const UPTIME_DETAILS = { monitor: { id: "m1" }, groupedChecks: [] };
const TOOL_NAMES = ["list_monitors", "get_monitor_statuses", "get_uptime_details", "get_monitor"];

let mongod: MongoMemoryServer;
let url: string;
let close: () => Promise<void>;
let service: ApiKeysService;

const teamId = new mongoose.Types.ObjectId().toString();
const userId = new mongoose.Types.ObjectId().toString();
type ServiceMethod = (args: Record<string, unknown>) => Promise<unknown>;
const getMonitorsByTeamId = jest.fn<ServiceMethod>();
const getStatusSummariesByTeamId = jest.fn<ServiceMethod>();
const getUptimeDetailsById = jest.fn<ServiceMethod>();
const getMonitorById = jest.fn<ServiceMethod>();
const monitorService = { getMonitorsByTeamId, getStatusSummariesByTeamId, getUptimeDetailsById, getMonitorById };

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
	await ApiKeyModel.init();

	const logger = createMockLogger();
	service = new ApiKeysService(new MongoApiKeysRepository(), new EncryptionService([], logger, nodeCrypto));
	const controller = new MonitorController(monitorService as never, {} as never);

	const app = express();
	app.use(express.json());
	app.all(
		"/api/v1/mcp",
		createVerifyMcpApiKey(service),
		apiKeyLimiter,
		createMcpRequestHandler(collectMcpTools(monitorRoutes, controller), logger as never)
	);
	app.use(handleErrors(logger));
	const server = app.listen(0);
	await new Promise((resolve) => server.once("listening", resolve));
	url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/mcp`;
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
	getMonitorsByTeamId.mockResolvedValue(MONITORS);
	getStatusSummariesByTeamId.mockResolvedValue(STATUSES);
	getUptimeDetailsById.mockResolvedValue(UPTIME_DETAILS);
	getMonitorById.mockResolvedValue(MONITORS[0]);
});

const createKey = async (scopes: string[], expiresAt?: string) => {
	const { key } = await service.createApiKey({ teamId, userId, name: "Agent", scopes, expiresAt });
	return key;
};

const post = (token: string | undefined, method: string, params?: Record<string, unknown>) =>
	fetch(url, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Accept: "application/json, text/event-stream",
			...(token ? { Authorization: `Bearer ${token}` } : {}),
		},
		body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
	});

const readRpc = async (response: Response): Promise<RpcResponse> => {
	const text = await response.text();
	if (!response.headers.get("content-type")?.includes("text/event-stream")) return JSON.parse(text) as RpcResponse;
	const data = text.split("\n").find((line) => line.startsWith("data: "));
	if (!data) throw new Error(`No data line in: ${text}`);
	return JSON.parse(data.slice("data: ".length)) as RpcResponse;
};

const rpc = async (token: string, method: string, params?: Record<string, unknown>) => {
	const response = await post(token, method, params);
	expect(response.status).toBe(200);
	return readRpc(response);
};

const callTool = (token: string, name: string, args: Record<string, unknown> = {}) => rpc(token, "tools/call", { name, arguments: args });

describe("MCP endpoint authentication", () => {
	it("rejects a request with no Authorization header", async () => {
		const response = await post(undefined, "tools/list");

		expect(response.status).toBe(401);
	});

	it("rejects a session token", async () => {
		const token = jwt.sign({ id: userId, teamId, role: ["admin"], email: "ada@example.com" }, JWT_SECRET);

		const response = await post(token, "tools/list");

		expect(response.status).toBe(401);
	});

	it("rejects a key that does not exist", async () => {
		const key = await createKey(["*:read"]);
		await ApiKeyModel.deleteMany({});

		const response = await post(key, "tools/list");

		expect(response.status).toBe(401);
	});

	it("rejects an expired key", async () => {
		const key = await createKey(["*:read"], new Date(Date.now() + 50).toISOString());
		await new Promise((resolve) => setTimeout(resolve, 100));

		const response = await post(key, "tools/list");

		expect(response.status).toBe(401);
	});

	it("answers GET with 405 for a valid key", async () => {
		const key = await createKey(["*:read"]);

		const response = await fetch(url, { headers: { Authorization: `Bearer ${key}` } });

		expect(response.status).toBe(405);
		expect(response.headers.get("allow")).toBe("POST");
	});

	it("answers GET with 401 when there is no key", async () => {
		const response = await fetch(url);

		expect(response.status).toBe(401);
	});
});

describe("MCP tool listing", () => {
	it.each([["monitors:read"], ["*:read"]])("lists the monitor tools for a key with %s", async (scope) => {
		const key = await createKey([scope]);

		const { result } = await rpc(key, "tools/list");

		expect(result?.tools?.map((tool) => tool.name)).toEqual(TOOL_NAMES);
	});

	it("marks every tool read-only", async () => {
		const key = await createKey(["monitors:read"]);

		const { result } = await rpc(key, "tools/list");

		expect(result?.tools?.map((tool) => tool.annotations)).toEqual(TOOL_NAMES.map(() => ({ readOnlyHint: true })));
	});

	it("describes the tool's inputs and marks it read-only", async () => {
		const key = await createKey(["monitors:read"]);

		const { result } = await rpc(key, "tools/list");

		const [tool] = result?.tools ?? [];
		expect(Object.keys(tool?.inputSchema.properties ?? {})).toEqual(["type", "filter", "tags"]);
		expect(tool?.annotations).toEqual({ readOnlyHint: true });
		expect(tool?.description).toContain("monitors");
	});

	it.each([["incidents:read"], ["monitors:write"], ["*:write"]])("lists no tools for a key with only %s", async (scope) => {
		const key = await createKey([scope]);

		const { result } = await rpc(key, "tools/list");

		expect(result?.tools ?? []).toEqual([]);
	});
});

describe("MCP list_monitors", () => {
	it("returns the monitors as JSON text", async () => {
		const key = await createKey(["monitors:read"]);

		const { result } = await callTool(key, "list_monitors");

		expect(result?.isError).toBe(false);
		expect(JSON.parse(result?.content?.[0]?.text ?? "")).toEqual(MONITORS);
	});

	it("reads the team from the key", async () => {
		const key = await createKey(["monitors:read"]);

		await callTool(key, "list_monitors");

		expect(getMonitorsByTeamId).toHaveBeenCalledWith({ teamId, type: undefined, tags: undefined, filter: undefined });
	});

	it("ignores a teamId argument", async () => {
		const key = await createKey(["monitors:read"]);
		const otherTeamId = new mongoose.Types.ObjectId().toString();

		await callTool(key, "list_monitors", { teamId: otherTeamId });

		expect(getMonitorsByTeamId).toHaveBeenCalledWith(expect.objectContaining({ teamId }));
	});

	it("passes the filters to the service", async () => {
		const key = await createKey(["monitors:read"]);

		await callTool(key, "list_monitors", { type: "http", tags: ["production"], filter: "api" });

		expect(getMonitorsByTeamId).toHaveBeenCalledWith({ teamId, type: "http", tags: ["production"], filter: "api" });
	});

	it("rejects an invalid argument without calling the service", async () => {
		const key = await createKey(["monitors:read"]);

		const response = await callTool(key, "list_monitors", { type: "website" });

		expect(response.error ?? response.result?.isError).toBeTruthy();
		expect(getMonitorsByTeamId).not.toHaveBeenCalled();
	});

	it("does not run for a key whose scopes hide the tool", async () => {
		const key = await createKey(["incidents:read"]);

		const response = await callTool(key, "list_monitors");

		expect(response.error ?? response.result?.isError).toBeTruthy();
		expect(getMonitorsByTeamId).not.toHaveBeenCalled();
	});

	it("reports an AppError from the service as an error result with its message", async () => {
		const key = await createKey(["monitors:read"]);
		getMonitorsByTeamId.mockRejectedValue(new AppError(middlewareErrors.forbidden, { message: "Team is suspended" }));

		const { result } = await callTool(key, "list_monitors");

		expect(result?.isError).toBe(true);
		expect(result?.content?.[0]?.text).toBe("Team is suspended");
	});

	it("does not show the client an unexpected error's message", async () => {
		const key = await createKey(["monitors:read"]);
		getMonitorsByTeamId.mockRejectedValue(new Error("mongodb://admin:hunter2@db:27017 refused"));

		const response = await post(key, "tools/call", { name: "list_monitors", arguments: {} });

		expect(await response.text()).not.toContain("hunter2");
	});
});

const inputSchemaOf = async (key: string, name: string) => {
	const { result } = await rpc(key, "tools/list");
	return result?.tools?.find((tool) => tool.name === name)?.inputSchema;
};

const jsonOf = (response: RpcResponse) => JSON.parse(response.result?.content?.[0]?.text ?? "") as unknown;

const isRejected = (response: RpcResponse) => Boolean(response.error ?? response.result?.isError);

describe("MCP get_monitor_statuses", () => {
	it("returns the status summaries as JSON text", async () => {
		const key = await createKey(["monitors:read"]);

		const response = await callTool(key, "get_monitor_statuses");

		expect(response.result?.isError).toBe(false);
		expect(jsonOf(response)).toEqual(STATUSES);
	});

	it("reads the team from the key", async () => {
		const key = await createKey(["monitors:read"]);

		await callTool(key, "get_monitor_statuses");

		expect(getStatusSummariesByTeamId).toHaveBeenCalledWith({ teamId });
	});

	it("takes no arguments", async () => {
		const key = await createKey(["monitors:read"]);

		const inputSchema = await inputSchemaOf(key, "get_monitor_statuses");

		expect(inputSchema?.properties ?? {}).toEqual({});
	});
});

describe("MCP get_uptime_details", () => {
	it("returns the uptime details as JSON text", async () => {
		const key = await createKey(["monitors:read"]);

		const response = await callTool(key, "get_uptime_details", { monitorId: "m1", dateRange: "week" });

		expect(response.result?.isError).toBe(false);
		expect(jsonOf(response)).toEqual(UPTIME_DETAILS);
	});

	it("passes the key's team, the monitor and the date range to the service", async () => {
		const key = await createKey(["monitors:read"]);

		await callTool(key, "get_uptime_details", { monitorId: "m1", dateRange: "week" });

		expect(getUptimeDetailsById).toHaveBeenCalledWith({ teamId, monitorId: "m1", dateRange: "week" });
	});

	it("requires monitorId and dateRange", async () => {
		const key = await createKey(["monitors:read"]);

		const inputSchema = await inputSchemaOf(key, "get_uptime_details");

		expect(Object.keys(inputSchema?.properties ?? {})).toEqual(["monitorId", "dateRange"]);
		expect(inputSchema?.required).toEqual(["monitorId", "dateRange"]);
	});

	it.each([
		["no dateRange", { monitorId: "m1" }],
		["an invalid dateRange", { monitorId: "m1", dateRange: "fortnight" }],
		["no monitorId", { dateRange: "week" }],
	])("rejects a call with %s without calling the service", async (_label, args) => {
		const key = await createKey(["monitors:read"]);

		const response = await callTool(key, "get_uptime_details", args);

		expect(isRejected(response)).toBe(true);
		expect(getUptimeDetailsById).not.toHaveBeenCalled();
	});

	it("reports a monitor that is not an uptime monitor", async () => {
		const key = await createKey(["monitors:read"]);
		getUptimeDetailsById.mockRejectedValue(new AppError(monitorErrors.notUptimeMonitor));

		const { result } = await callTool(key, "get_uptime_details", { monitorId: "m1", dateRange: "week" });

		expect(result?.isError).toBe(true);
		expect(result?.content?.[0]?.text).toBe("The monitor is not an uptime monitor");
	});
});

describe("MCP get_monitor", () => {
	it("returns the monitor as JSON text", async () => {
		const key = await createKey(["monitors:read"]);

		const response = await callTool(key, "get_monitor", { monitorId: "m1" });

		expect(response.result?.isError).toBe(false);
		expect(jsonOf(response)).toEqual(MONITORS[0]);
	});

	it("passes the key's team and the monitor to the service", async () => {
		const key = await createKey(["monitors:read"]);

		await callTool(key, "get_monitor", { monitorId: "m1" });

		expect(getMonitorById).toHaveBeenCalledWith({ teamId, monitorId: "m1" });
	});

	it("rejects a call with no monitorId without calling the service", async () => {
		const key = await createKey(["monitors:read"]);

		const response = await callTool(key, "get_monitor");

		expect(isRejected(response)).toBe(true);
		expect(getMonitorById).not.toHaveBeenCalled();
	});

	it("reports a monitor the team does not have", async () => {
		const key = await createKey(["monitors:read"]);
		getMonitorById.mockRejectedValue(new AppError(monitorErrors.notFound));

		const { result } = await callTool(key, "get_monitor", { monitorId: "another-teams-monitor" });

		expect(result?.isError).toBe(true);
		expect(result?.content?.[0]?.text).toBe("Monitor not found");
	});
});

describe("MCP monitor tools and scopes", () => {
	it.each([
		["get_monitor_statuses", {}, getStatusSummariesByTeamId],
		["get_uptime_details", { monitorId: "m1", dateRange: "week" }, getUptimeDetailsById],
		["get_monitor", { monitorId: "m1" }, getMonitorById],
	])("does not run %s for a key whose scopes hide it", async (name, args, serviceMethod) => {
		const key = await createKey(["incidents:read"]);

		const response = await callTool(key, name, args);

		expect(isRejected(response)).toBe(true);
		expect(serviceMethod).not.toHaveBeenCalled();
	});
});
