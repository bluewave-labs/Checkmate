import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import express from "express";
import jwt from "jsonwebtoken";
import nodeCrypto from "node:crypto";
import type { AddressInfo } from "node:net";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import CheckController from "../../src/api/controllers/checkController.ts";
import DiagnosticController from "../../src/api/controllers/diagnosticController.ts";
import IncidentController from "../../src/api/controllers/incidentController.ts";
import MaintenanceWindowController from "../../src/api/controllers/maintenanceWindowController.ts";
import MonitorController from "../../src/api/controllers/monitorController.ts";
import NotificationController from "../../src/api/controllers/notificationController.ts";
import StatusPageController from "../../src/api/controllers/statusPageController.ts";
import TagsController from "../../src/api/controllers/tagController.ts";
import GroupsController from "../../src/api/controllers/groupController.ts";
import { collectMcpTools, createMcpRequestHandler } from "../../src/api/mcp/mcpHandler.ts";
import { handleErrors } from "../../src/api/middleware/handleErrors.ts";
import { middlewareErrors } from "../../src/api/middleware/middleware.errors.ts";
import { apiKeyLimiter } from "../../src/api/middleware/rateLimiter.ts";
import { createRequireMcpEnabled } from "../../src/api/middleware/requireMcpEnabled.ts";
import { createVerifyMcpApiKey } from "../../src/api/middleware/verifyMcpApiKey.ts";
import { checkRoutes } from "../../src/api/routes/checkRoutes.ts";
import { diagnosticRoutes } from "../../src/api/routes/diagnosticRoutes.ts";
import { incidentRoutes } from "../../src/api/routes/incidentRoutes.ts";
import { maintenanceWindowRoutes } from "../../src/api/routes/maintenanceWindowRoutes.ts";
import { monitorRoutes } from "../../src/api/routes/monitorRoutes.ts";
import { notificationRoutes } from "../../src/api/routes/notificationRoutes.ts";
import { statusPageRoutes } from "../../src/api/routes/statusPageRoutes.ts";
import { tagRoutes } from "../../src/api/routes/tagRoutes.ts";
import { groupRoutes } from "../../src/api/routes/groupRoutes.ts";
import { groupErrors } from "../../src/domain/groups/group.errors.ts";
import { ApiKeyModel } from "../../src/domain/api-keys/api-key.model.ts";
import MongoApiKeysRepository from "../../src/domain/api-keys/api-key.repository.mongo.ts";
import { ApiKeysService } from "../../src/domain/api-keys/api-key.service.ts";
import { incidentErrors } from "../../src/domain/incidents/incident.errors.ts";
import { maintenanceWindowErrors } from "../../src/domain/maintenance-windows/maintenance-window.errors.ts";
import { monitorErrors } from "../../src/domain/monitors/monitor.errors.ts";
import { notificationErrors } from "../../src/domain/notifications/notification.errors.ts";
import { statusPageErrors } from "../../src/domain/status-pages/status-page.errors.ts";
import { tagErrors } from "../../src/domain/tags/tag.errors.ts";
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
const MONITOR_ID = "64b000000000000000000001";
const OTHER_MONITOR_ID = "64b000000000000000000002";
const INCIDENT_ID = "64c000000000000000000001";
const TAG_ID = "64d000000000000000000001";
const MONITORS = [{ id: MONITOR_ID, name: "API", type: "http" }];
const STATUSES = [{ id: MONITOR_ID, status: "up", uptimePercentage: 99.9, avgResponseTime: 120 }];
const UPTIME_DETAILS = { monitor: { id: MONITOR_ID }, groupedChecks: [] };
const INCIDENT_PAGE = { incidents: [{ id: INCIDENT_ID, monitorId: MONITOR_ID, status: true }], count: 1 };
const INCIDENT = { incident: { id: INCIDENT_ID }, monitor: { id: MONITOR_ID }, user: null };
const RESOLVED_INCIDENT = { id: INCIDENT_ID, monitorId: MONITOR_ID, status: false, resolutionType: "manual" };
const CHECK_PAGE = { checks: [{ id: "c1", status: false, responseTime: 0 }], checksCount: 1 };
const WINDOW_PAGE = { maintenanceWindows: [{ id: "w1", name: "Deploy", active: true }], maintenanceWindowCount: 1 };
const MONITOR_TOOLS = ["list_monitors", "get_monitor_statuses", "get_uptime_details", "get_monitor"];
const INCIDENT_TOOLS = ["list_incidents", "get_incident"];
const CHECK_TOOLS = ["list_checks"];
const WINDOW_TOOLS = ["list_maintenance_windows"];
const NOTIFICATION_TOOLS = ["list_notification_channels", "get_notification_channel"];
const NOTIFICATION_WRITE_TOOLS = [
	"create_notification_channel",
	"test_monitor_notifications",
	"test_notification_channel",
	"delete_notification_channel",
	"edit_notification_channel",
];
const STATUS_PAGE_TOOLS = ["list_status_pages"];
const STATUS_PAGE_WRITE_TOOLS = ["create_status_page", "edit_status_page", "delete_status_page"];
const TAG_TOOLS = ["list_tags", "get_tag"];
const TAG_WRITE_TOOLS = ["create_tag", "edit_tag", "delete_tag"];
const GROUP_TOOLS = ["list_groups", "get_group"];
const GROUP_WRITE_TOOLS = ["create_group", "rename_group", "delete_group"];
const TOOL_NAMES = [
	...MONITOR_TOOLS,
	...INCIDENT_TOOLS,
	...CHECK_TOOLS,
	...WINDOW_TOOLS,
	...NOTIFICATION_TOOLS,
	...STATUS_PAGE_TOOLS,
	...TAG_TOOLS,
	...GROUP_TOOLS,
];
const INCIDENT_WRITE_TOOLS = ["resolve_incident"];
const WINDOW_WRITE_TOOLS = ["create_maintenance_window", "edit_maintenance_window", "delete_maintenance_window"];
const WINDOW = { id: "w1", name: "Deploy", active: true };
const MONITOR_WRITE_TOOLS = ["pause_monitors", "update_monitor_notifications", "create_monitor", "edit_monitor", "delete_monitor"];
const PAUSE_RESULT = { monitors: [{ id: MONITOR_ID, isActive: false }], failedCount: 0 };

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
const createMonitor = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const editMonitor = jest.fn<ServiceMethod>();
const bulkPauseMonitors = jest.fn<ServiceMethod>();
const deleteMonitor = jest.fn<ServiceMethod>();
const pauseMonitor = jest.fn<ServiceMethod>();
const updateMonitorNotifications = jest.fn<ServiceMethod>();
const monitorService = {
	getMonitorsByTeamId,
	getStatusSummariesByTeamId,
	getUptimeDetailsById,
	getMonitorById,
	createMonitor,
	editMonitor,
	bulkPauseMonitors,
	deleteMonitor,
	pauseMonitor,
	updateNotifications: updateMonitorNotifications,
};
const getIncidentsByTeam = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const getIncidentById = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const resolveIncident = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const getChecksByMonitor = jest.fn<ServiceMethod>();
const getMaintenanceWindowsByTeamId = jest.fn<ServiceMethod>();
const createMaintenanceWindow = jest.fn<ServiceMethod>();
const editMaintenanceWindow = jest.fn<ServiceMethod>();
const deleteMaintenanceWindow = jest.fn<ServiceMethod>();
const maintenanceWindowService = { getMaintenanceWindowsByTeamId, createMaintenanceWindow, editMaintenanceWindow, deleteMaintenanceWindow };
const findNotificationsByTeamId = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const findNotificationById = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const createNotification = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const mergeWithStored = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const updateNotificationById = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const deleteNotificationById = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const sendTestNotification = jest.fn<(...args: unknown[]) => Promise<boolean>>();
const testAllNotifications = jest.fn<(...args: unknown[]) => Promise<boolean>>();
const findMonitorForTest = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const notificationsService = {
	findNotificationsByTeamId,
	findById: findNotificationById,
	createNotification,
	mergeWithStored,
	updateById: updateNotificationById,
	deleteById: deleteNotificationById,
	sendTestNotification,
	testAllNotifications,
};
const CHANNELS = [
	{ id: "n1", teamId: "t1", type: "slack", notificationName: "#alerts", webhookUrlSet: true, accessTokenSet: false, topicSet: false },
	{
		id: "n2",
		teamId: "t1",
		type: "email",
		notificationName: "Ops",
		address: "ops@example.com",
		webhookUrlSet: false,
		accessTokenSet: false,
		topicSet: false,
	},
];
const getStatusPagesByTeamId = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const createStatusPage = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const updateStatusPage = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const deleteStatusPage = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const statusPageService = { getStatusPagesByTeamId, createStatusPage, updateStatusPage, deleteStatusPage };
const MONITOR_OBJECT_ID = "6ada41dccb2d96785934ccac";
const STATUS_PAGES = [
	{ id: "s1", teamId: "team", companyName: "Acme", url: "acme", type: ["uptime"], monitors: [MONITOR_OBJECT_ID], isPublished: true },
];
const STATUS_PAGE_BODY = {
	type: "uptime",
	companyName: "Acme",
	url: "acme",
	monitors: [MONITOR_OBJECT_ID],
	isPublished: true,
	showUptimePercentage: true,
};
const createTag = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const getTag = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const getTagsByTeamId = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const updateTag = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const deleteTag = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const tagsService = { createTag, getTag, getTagsByTeamId, updateTag, deleteTag };
const TAGS = [
	{ id: "t1", teamId: "team", name: "production", color: "#13715B" },
	{ id: "t2", teamId: "team", name: "staging" },
];
const createGroup = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const getGroup = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const getGroupsByTeamId = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const renameGroup = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const deleteGroup = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const groupsService = { createGroup, getGroup, getGroupsByTeamId, renameGroup, deleteGroup };
const GROUP_ID = "64f1a2b3c4d5e6f7a8b9c0d1";
const GROUPS = [
	{ id: GROUP_ID, teamId: "team", name: "Websites" },
	{ id: "64f1a2b3c4d5e6f7a8b9c0d2", teamId: "team", name: "Databases" },
];
const getSystemStats = jest.fn<() => Promise<unknown>>();
const DIAGNOSTIC_TOOLS = ["get_system_diagnostics"];
const DIAGNOSTICS = {
	uptimeMs: 60_000,
	eventLoopDelayMs: 2,
	cpuUsage: { usagePercentage: 0.1 },
	mongoStats: { dbName: "uptime_db", collections: [] },
};
const getCachedDBSettings = jest.fn<() => Promise<{ mcpEnabled: boolean }>>();
const logger = createMockLogger();

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
	await ApiKeyModel.init();

	service = new ApiKeysService(new MongoApiKeysRepository(), new EncryptionService([], logger, nodeCrypto));
	const tools = [
		...collectMcpTools(monitorRoutes, new MonitorController(monitorService as never, notificationsService as never)),
		...collectMcpTools(incidentRoutes, new IncidentController({ getIncidentsByTeam, getIncidentById, resolveIncident } as never)),
		...collectMcpTools(checkRoutes, new CheckController({ getChecksByMonitor } as never)),
		...collectMcpTools(maintenanceWindowRoutes, new MaintenanceWindowController(maintenanceWindowService as never)),
		...collectMcpTools(notificationRoutes, new NotificationController(notificationsService as never, { findById: findMonitorForTest } as never)),
		...collectMcpTools(statusPageRoutes, new StatusPageController(statusPageService as never)),
		...collectMcpTools(tagRoutes, new TagsController(tagsService as never)),
		...collectMcpTools(groupRoutes, new GroupsController(groupsService as never)),
		...collectMcpTools(diagnosticRoutes, new DiagnosticController({ getSystemStats } as never)),
	];

	const app = express();
	app.use(express.json());
	app.all(
		"/api/v1/mcp",
		createRequireMcpEnabled({ getCachedDBSettings } as never),
		createVerifyMcpApiKey(service),
		apiKeyLimiter,
		createMcpRequestHandler(tools, logger as never)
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
	getCachedDBSettings.mockResolvedValue({ mcpEnabled: true });
	getSystemStats.mockResolvedValue(DIAGNOSTICS);
	getMonitorsByTeamId.mockResolvedValue(MONITORS);
	getStatusSummariesByTeamId.mockResolvedValue(STATUSES);
	getUptimeDetailsById.mockResolvedValue(UPTIME_DETAILS);
	getMonitorById.mockResolvedValue(MONITORS[0]);
	createMonitor.mockResolvedValue(MONITORS[0]);
	editMonitor.mockResolvedValue(MONITORS[0]);
	bulkPauseMonitors.mockResolvedValue(PAUSE_RESULT);
	deleteMonitor.mockResolvedValue(MONITORS[0]);
	pauseMonitor.mockResolvedValue(MONITORS[0]);
	getIncidentsByTeam.mockResolvedValue(INCIDENT_PAGE);
	getIncidentById.mockResolvedValue(INCIDENT);
	resolveIncident.mockResolvedValue(RESOLVED_INCIDENT);
	getChecksByMonitor.mockResolvedValue(CHECK_PAGE);
	getMaintenanceWindowsByTeamId.mockResolvedValue(WINDOW_PAGE);
	createMaintenanceWindow.mockResolvedValue(undefined);
	editMaintenanceWindow.mockResolvedValue(WINDOW);
	deleteMaintenanceWindow.mockResolvedValue(undefined);
	findNotificationsByTeamId.mockResolvedValue(CHANNELS);
	findNotificationById.mockResolvedValue(CHANNELS[0]);
	mergeWithStored.mockResolvedValue({ type: "slack", notificationName: "#alerts", webhookUrl: "https://hooks.example.com/stored" });
	updateNotificationById.mockResolvedValue(CHANNELS[0]);
	deleteNotificationById.mockResolvedValue(CHANNELS[0]);
	createNotification.mockResolvedValue(CHANNELS[0]);
	updateMonitorNotifications.mockResolvedValue(2);
	sendTestNotification.mockResolvedValue(true);
	testAllNotifications.mockResolvedValue(true);
	findMonitorForTest.mockResolvedValue({ id: MONITOR_ID, notifications: ["n1", "n2"] });
	getStatusPagesByTeamId.mockResolvedValue(STATUS_PAGES);
	createStatusPage.mockResolvedValue(STATUS_PAGES[0]);
	updateStatusPage.mockResolvedValue(STATUS_PAGES[0]);
	deleteStatusPage.mockResolvedValue(undefined);
	createTag.mockResolvedValue(TAGS[0]);
	getTag.mockResolvedValue(TAGS[0]);
	getTagsByTeamId.mockResolvedValue(TAGS);
	updateTag.mockResolvedValue(TAGS[0]);
	deleteTag.mockResolvedValue(TAGS[0]);
	createGroup.mockResolvedValue(GROUPS[0]);
	getGroup.mockResolvedValue(GROUPS[0]);
	getGroupsByTeamId.mockResolvedValue(GROUPS);
	renameGroup.mockResolvedValue(GROUPS[0]);
	deleteGroup.mockResolvedValue(GROUPS[0]);
});

const createKey = async (scopes: string[], expiresAt?: string, role?: "user" | "admin") => {
	const { key } = await service.createApiKey({ teamId, userId, name: "Agent", role, scopes, expiresAt });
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

const changingTools = <T extends { annotations?: Record<string, unknown> }>(tools: T[] | undefined): T[] =>
	(tools ?? []).filter((tool) => tool.annotations?.readOnlyHint !== true);

describe("MCP tool listing", () => {
	it.each([
		["*:read", TOOL_NAMES],
		["monitors:read", MONITOR_TOOLS],
		["incidents:read", INCIDENT_TOOLS],
		["checks:read", CHECK_TOOLS],
		["maintenance-window:read", WINDOW_TOOLS],
		["notifications:read", NOTIFICATION_TOOLS],
		["status-page:read", STATUS_PAGE_TOOLS],
		["tags:read", TAG_TOOLS],
		["groups:read", GROUP_TOOLS],
		["incidents:write", [...INCIDENT_TOOLS, ...INCIDENT_WRITE_TOOLS]],
		["monitors:write", [...MONITOR_TOOLS, ...MONITOR_WRITE_TOOLS]],
		["maintenance-window:write", [...WINDOW_TOOLS, ...WINDOW_WRITE_TOOLS]],
		["notifications:write", [...NOTIFICATION_TOOLS, ...NOTIFICATION_WRITE_TOOLS]],
		["status-page:write", [...STATUS_PAGE_TOOLS, ...STATUS_PAGE_WRITE_TOOLS]],
		["tags:write", [...TAG_TOOLS, ...TAG_WRITE_TOOLS]],
		["groups:write", [...GROUP_TOOLS, ...GROUP_WRITE_TOOLS]],
		["diagnostic:write", DIAGNOSTIC_TOOLS],
		[
			"*:write",
			[
				...TOOL_NAMES,
				...MONITOR_WRITE_TOOLS,
				...INCIDENT_WRITE_TOOLS,
				...WINDOW_WRITE_TOOLS,
				...NOTIFICATION_WRITE_TOOLS,
				...STATUS_PAGE_WRITE_TOOLS,
				...TAG_WRITE_TOOLS,
				...GROUP_WRITE_TOOLS,
				...DIAGNOSTIC_TOOLS,
			],
		],
	])("lists the tools a key with %s may use", async (scope, expected) => {
		const key = await createKey([scope]);

		const { result } = await rpc(key, "tools/list");

		expect((result?.tools ?? []).map((tool) => tool.name).sort()).toEqual([...expected].sort());
	});

	it("lists the tools of every scope a key has", async () => {
		const key = await createKey(["incidents:read", "checks:read"]);

		const { result } = await rpc(key, "tools/list");

		expect(result?.tools?.map((tool) => tool.name)).toEqual([...INCIDENT_TOOLS, ...CHECK_TOOLS]);
	});

	it("lists a resource's read and write tools for a key with both scopes", async () => {
		const key = await createKey(["incidents:read", "incidents:write"]);

		const { result } = await rpc(key, "tools/list");

		expect(result?.tools?.map((tool) => tool.name)).toEqual([...INCIDENT_TOOLS, ...INCIDENT_WRITE_TOOLS]);
	});

	it("marks a write tool as neither read-only nor destructive", async () => {
		const key = await createKey(["incidents:write"]);

		const { result } = await rpc(key, "tools/list");

		expect(changingTools(result?.tools).map((tool) => tool.annotations)).toEqual([{ readOnlyHint: false, destructiveHint: false }]);
	});

	it("marks only the delete tool destructive among the monitor write tools", async () => {
		const key = await createKey(["monitors:write"]);

		const { result } = await rpc(key, "tools/list");

		const hints = Object.fromEntries(changingTools(result?.tools).map((tool) => [tool.name, tool.annotations]));
		expect(hints).toEqual({
			pause_monitors: { readOnlyHint: false, destructiveHint: false },
			update_monitor_notifications: { readOnlyHint: false, destructiveHint: false },
			create_monitor: { readOnlyHint: false, destructiveHint: false },
			edit_monitor: { readOnlyHint: false, destructiveHint: false },
			delete_monitor: { readOnlyHint: false, destructiveHint: true },
		});
	});

	it("marks only the delete tool destructive among the maintenance window write tools", async () => {
		const key = await createKey(["maintenance-window:write"]);

		const { result } = await rpc(key, "tools/list");

		const hints = Object.fromEntries(changingTools(result?.tools).map((tool) => [tool.name, tool.annotations]));
		expect(hints).toEqual({
			create_maintenance_window: { readOnlyHint: false, destructiveHint: false },
			edit_maintenance_window: { readOnlyHint: false, destructiveHint: false },
			delete_maintenance_window: { readOnlyHint: false, destructiveHint: true },
		});
	});

	it("marks every read tool read-only", async () => {
		const key = await createKey(["*:read"]);

		const { result } = await rpc(key, "tools/list");

		expect(result?.tools?.map((tool) => tool.annotations)).toEqual(TOOL_NAMES.map(() => ({ readOnlyHint: true })));
	});

	it("describes the tool's inputs and marks it read-only", async () => {
		const key = await createKey(["monitors:read"]);

		const { result } = await rpc(key, "tools/list");

		const [tool] = result?.tools ?? [];
		expect(Object.keys(tool?.inputSchema.properties ?? {})).toEqual(["type", "filter", "tags", "group"]);
		expect(tool?.annotations).toEqual({ readOnlyHint: true });
		expect(tool?.description).toContain("monitors");
	});

	it.each([["geo-checks:read"], ["geo-checks:write"]])("lists no tools for a key with only %s", async (scope) => {
		const key = await createKey([scope]);

		const { result } = await rpc(key, "tools/list");

		expect(result?.tools ?? []).toEqual([]);
	});
});

describe("MCP malformed ids", () => {
	const page = { sortOrder: "desc", dateRange: "day", page: 0, rowsPerPage: 25 };

	it.each([
		["get_monitor", { monitorId: "not-an-id" }, "Must be a valid monitor ID", getMonitorById],
		["get_uptime_details", { monitorId: "abc", dateRange: "day" }, "Must be a valid monitor ID", getUptimeDetailsById],
		["edit_monitor", { monitorId: "not-an-id", name: "Renamed" }, "Must be a valid monitor ID", editMonitor],
		["delete_monitor", { monitorId: "not-an-id" }, "Must be a valid monitor ID", deleteMonitor],
		["pause_monitors", { monitorIds: [MONITOR_ID, "abc"], pause: true }, "Must be a valid monitor ID", bulkPauseMonitors],
		["list_monitors", { tags: "production" }, "Must be a valid tag ID", getMonitorsByTeamId],
		["list_checks", { ...page, monitorId: "abc" }, "Must be a valid monitor ID", getChecksByMonitor],
		["list_incidents", { ...page, monitorId: "abc" }, "Must be a valid monitor ID", getIncidentsByTeam],
		["get_incident", { incidentId: "abc" }, "Must be a valid incident ID", getIncidentById],
		["resolve_incident", { incidentId: "abc" }, "Must be a valid incident ID", resolveIncident],
	])("%s names the bad id without calling the service", async (tool, args, message, serviceMethod) => {
		const key = await createKey(["monitors:read", "monitors:write", "checks:read", "incidents:read", "incidents:write"]);

		const response = await callTool(key, tool, args);

		expect(isRejected(response)).toBe(true);
		expect(JSON.stringify(response)).toContain(message);
		expect(serviceMethod).not.toHaveBeenCalled();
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

		await callTool(key, "list_monitors", { type: "http", tags: [TAG_ID], filter: "api" });

		expect(getMonitorsByTeamId).toHaveBeenCalledWith({ teamId, type: "http", tags: [TAG_ID], filter: "api" });
	});

	it("passes a group to the service", async () => {
		const key = await createKey(["monitors:read"]);

		await callTool(key, "list_monitors", { group: GROUP_ID });

		expect(getMonitorsByTeamId).toHaveBeenCalledWith(expect.objectContaining({ teamId, group: GROUP_ID }));
	});

	it("passes an empty group, which asks for monitors in no group", async () => {
		const key = await createKey(["monitors:read"]);

		await callTool(key, "list_monitors", { group: "" });

		expect(getMonitorsByTeamId).toHaveBeenCalledWith(expect.objectContaining({ teamId, group: "" }));
	});

	it("tells the agent what the group filter does", async () => {
		const key = await createKey(["monitors:read"]);

		const inputSchema = await inputSchemaOf(key, "list_monitors");

		expect(inputSchema?.properties?.group).toMatchObject({
			description: "Only monitors in the group with this id, from list_groups. An empty value returns monitors that are in no group.",
		});
	});

	it("rejects a group name, since the filter takes an id", async () => {
		const key = await createKey(["monitors:read"]);

		const response = await callTool(key, "list_monitors", { group: "Websites" });

		expect(isRejected(response)).toBe(true);
		expect(getMonitorsByTeamId).not.toHaveBeenCalled();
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

		const response = await callTool(key, "get_uptime_details", { monitorId: MONITOR_ID, dateRange: "week" });

		expect(response.result?.isError).toBe(false);
		expect(jsonOf(response)).toEqual(UPTIME_DETAILS);
	});

	it("passes the key's team, the monitor and the date range to the service", async () => {
		const key = await createKey(["monitors:read"]);

		await callTool(key, "get_uptime_details", { monitorId: MONITOR_ID, dateRange: "week" });

		expect(getUptimeDetailsById).toHaveBeenCalledWith({ teamId, monitorId: MONITOR_ID, dateRange: "week" });
	});

	it("requires monitorId and dateRange", async () => {
		const key = await createKey(["monitors:read"]);

		const inputSchema = await inputSchemaOf(key, "get_uptime_details");

		expect(Object.keys(inputSchema?.properties ?? {})).toEqual(["monitorId", "dateRange"]);
		expect(inputSchema?.required).toEqual(["monitorId", "dateRange"]);
	});

	it.each([
		["no dateRange", { monitorId: MONITOR_ID }],
		["an invalid dateRange", { monitorId: MONITOR_ID, dateRange: "fortnight" }],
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

		const { result } = await callTool(key, "get_uptime_details", { monitorId: MONITOR_ID, dateRange: "week" });

		expect(result?.isError).toBe(true);
		expect(result?.content?.[0]?.text).toBe("The monitor is not an uptime monitor");
	});
});

describe("MCP get_monitor", () => {
	it("returns the monitor as JSON text", async () => {
		const key = await createKey(["monitors:read"]);

		const response = await callTool(key, "get_monitor", { monitorId: MONITOR_ID });

		expect(response.result?.isError).toBe(false);
		expect(jsonOf(response)).toEqual(MONITORS[0]);
	});

	it("passes the key's team and the monitor to the service", async () => {
		const key = await createKey(["monitors:read"]);

		await callTool(key, "get_monitor", { monitorId: MONITOR_ID });

		expect(getMonitorById).toHaveBeenCalledWith({ teamId, monitorId: MONITOR_ID });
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

		const { result } = await callTool(key, "get_monitor", { monitorId: OTHER_MONITOR_ID });

		expect(result?.isError).toBe(true);
		expect(result?.content?.[0]?.text).toBe("Monitor not found");
	});
});

describe("MCP monitor tools and scopes", () => {
	it.each([
		["get_monitor_statuses", {}, getStatusSummariesByTeamId],
		["get_uptime_details", { monitorId: MONITOR_ID, dateRange: "week" }, getUptimeDetailsById],
		["get_monitor", { monitorId: MONITOR_ID }, getMonitorById],
	])("does not run %s for a key whose scopes hide it", async (name, args, serviceMethod) => {
		const key = await createKey(["incidents:read"]);

		const response = await callTool(key, name, args);

		expect(isRejected(response)).toBe(true);
		expect(serviceMethod).not.toHaveBeenCalled();
	});
});

describe("MCP create_monitor", () => {
	const scopes = ["monitors:write"];
	const http = { name: "API", type: "http", url: "https://example.com" };

	it("returns the created monitor as JSON text", async () => {
		const key = await createKey(scopes);

		const response = await callTool(key, "create_monitor", http);

		expect(response.result?.isError).toBe(false);
		expect(jsonOf(response)).toEqual(MONITORS[0]);
	});

	it("passes the key's team, the key's creator and the monitor with its defaults to the service", async () => {
		const key = await createKey(scopes);

		await callTool(key, "create_monitor", { ...http, interval: 300000 });

		expect(createMonitor).toHaveBeenCalledWith(
			teamId,
			userId,
			expect.objectContaining({ ...http, interval: 300000, statusWindowSize: 5, statusWindowThreshold: 60, proxyMode: "inherit" })
		);
	});

	it("passes a group id to the service, and tells the agent where the id comes from", async () => {
		const key = await createKey(scopes);

		await callTool(key, "create_monitor", { ...http, groupId: GROUP_ID });
		const inputSchema = await inputSchemaOf(key, "create_monitor");

		expect(createMonitor).toHaveBeenCalledWith(teamId, userId, expect.objectContaining({ groupId: GROUP_ID }));
		expect(inputSchema?.properties?.groupId).toMatchObject({
			description: "The id of the group the monitor is in, from list_groups. null or an empty value takes the monitor out of its group.",
		});
		expect(inputSchema?.properties).not.toHaveProperty("group");
	});

	it("rejects a group name in place of an id without calling the service", async () => {
		const key = await createKey(scopes);

		const response = await callTool(key, "create_monitor", { ...http, groupId: "Websites" });

		expect(isRejected(response)).toBe(true);
		expect(createMonitor).not.toHaveBeenCalled();
	});

	it("does not toggle a monitor's pause state", async () => {
		const key = await createKey(scopes);

		await callTool(key, "create_monitor", http);

		expect(pauseMonitor).not.toHaveBeenCalled();
	});

	it("requires only name and type, and takes no monitorId", async () => {
		const key = await createKey(scopes);

		const inputSchema = await inputSchemaOf(key, "create_monitor");

		expect(inputSchema?.required).toEqual(["name", "type"]);
		expect(inputSchema?.properties).not.toHaveProperty("monitorId");
		expect(inputSchema?.properties).toHaveProperty("url");
	});

	it("ignores a teamId argument", async () => {
		const key = await createKey(scopes);

		await callTool(key, "create_monitor", { ...http, teamId: "another-team" });

		expect(createMonitor).toHaveBeenCalledWith(teamId, userId, expect.not.objectContaining({ teamId: "another-team" }));
	});

	it.each([
		["no name", { type: "http", url: "https://example.com" }, "name"],
		["no type", { name: "API", url: "https://example.com" }, "type"],
		["an http monitor with no url", { name: "API", type: "http" }, "URL is required"],
		["a heartbeat monitor with no slug", { name: "Backup", type: "heartbeat" }, "A slug is required for heartbeat monitors"],
		["a dns monitor whose url is not a domain", { name: "DNS", type: "dns", url: "https://example.com/path" }, "Enter a valid domain"],
	])("rejects %s without calling the service", async (_label, args, message) => {
		const key = await createKey(scopes);

		const response = await callTool(key, "create_monitor", args);

		expect(isRejected(response)).toBe(true);
		expect(JSON.stringify(response)).toContain(message);
		expect(createMonitor).not.toHaveBeenCalled();
	});

	it("creates a heartbeat monitor with a slug and no url", async () => {
		const key = await createKey(scopes);

		const response = await callTool(key, "create_monitor", { name: "Backup", type: "heartbeat", heartbeatSlug: "nightly-backup" });

		expect(response.result?.isError).toBe(false);
		expect(createMonitor).toHaveBeenCalledWith(teamId, userId, expect.objectContaining({ type: "heartbeat", heartbeatSlug: "nightly-backup" }));
	});

	it("reports a heartbeat slug that is taken", async () => {
		const key = await createKey(scopes);
		const error = new AppError(monitorErrors.heartbeatSlugTaken);
		createMonitor.mockRejectedValue(error);

		const { result } = await callTool(key, "create_monitor", { name: "Backup", type: "heartbeat", heartbeatSlug: "nightly-backup" });

		expect(result?.isError).toBe(true);
		expect(result?.content?.[0]?.text).toBe(error.message);
	});
});

describe("MCP edit_monitor", () => {
	const scopes = ["monitors:write"];

	it("returns the edited monitor as JSON text", async () => {
		const key = await createKey(scopes);

		const response = await callTool(key, "edit_monitor", { monitorId: MONITOR_ID, name: "Renamed" });

		expect(response.result?.isError).toBe(false);
		expect(jsonOf(response)).toEqual(MONITORS[0]);
	});

	it("passes the key's team, the monitor and only the fields sent to the service", async () => {
		const key = await createKey(scopes);

		await callTool(key, "edit_monitor", { monitorId: MONITOR_ID, name: "Renamed", interval: 120000 });

		expect(editMonitor).toHaveBeenCalledWith({ teamId, monitorId: MONITOR_ID, body: { name: "Renamed", interval: 120000 } });
	});

	it("passes a group id to the service, and tells the agent where the id comes from", async () => {
		const key = await createKey(scopes);

		await callTool(key, "edit_monitor", { monitorId: MONITOR_ID, groupId: GROUP_ID });
		const inputSchema = await inputSchemaOf(key, "edit_monitor");

		expect(editMonitor).toHaveBeenCalledWith({ teamId, monitorId: MONITOR_ID, body: { groupId: GROUP_ID } });
		expect(inputSchema?.properties?.groupId).toMatchObject({
			description: "The id of the group the monitor is in, from list_groups. null or an empty value takes the monitor out of its group.",
		});
		expect(inputSchema?.properties).not.toHaveProperty("group");
	});

	it.each([null, ""])("takes a monitor out of its group when groupId is %j", async (groupId) => {
		const key = await createKey(scopes);

		await callTool(key, "edit_monitor", { monitorId: MONITOR_ID, groupId });

		expect(editMonitor).toHaveBeenCalledWith({ teamId, monitorId: MONITOR_ID, body: { groupId: null } });
	});

	it("does not reset the status window when the edit leaves it out", async () => {
		const key = await createKey(scopes);

		await callTool(key, "edit_monitor", { monitorId: MONITOR_ID, name: "Renamed" });

		const [{ body }] = editMonitor.mock.calls[0] as [{ body: Record<string, unknown> }];
		expect(body).not.toHaveProperty("statusWindowSize");
		expect(body).not.toHaveProperty("statusWindowThreshold");
	});

	it("requires only monitorId", async () => {
		const key = await createKey(scopes);

		const inputSchema = await inputSchemaOf(key, "edit_monitor");

		expect(inputSchema?.required).toEqual(["monitorId"]);
	});

	it.each([
		["no monitorId", { name: "Renamed" }],
		["a statusWindowSize of 21", { monitorId: MONITOR_ID, statusWindowSize: 21 }],
		["a dns url that is not a domain", { monitorId: MONITOR_ID, type: "dns", url: "https://example.com/path" }],
	])("rejects a call with %s without calling the service", async (_label, args) => {
		const key = await createKey(scopes);

		const response = await callTool(key, "edit_monitor", args);

		expect(isRejected(response)).toBe(true);
		expect(editMonitor).not.toHaveBeenCalled();
	});

	it("offers clearSecret as a boolean input", async () => {
		const key = await createKey(scopes);

		const inputSchema = await inputSchemaOf(key, "edit_monitor");

		expect(inputSchema?.properties?.clearSecret).toMatchObject({ type: "boolean" });
	});

	it("passes clearSecret to the service", async () => {
		const key = await createKey(scopes);

		await callTool(key, "edit_monitor", { monitorId: MONITOR_ID, clearSecret: true });

		expect(editMonitor).toHaveBeenCalledWith({ teamId, monitorId: MONITOR_ID, body: { clearSecret: true } });
	});

	it("rejects a secret sent with clearSecret without calling the service", async () => {
		const key = await createKey(scopes);

		const response = await callTool(key, "edit_monitor", { monitorId: MONITOR_ID, secret: "new-secret", clearSecret: true });

		expect(isRejected(response)).toBe(true);
		expect(editMonitor).not.toHaveBeenCalled();
	});

	it("reports a monitor the team does not have", async () => {
		const key = await createKey(scopes);
		editMonitor.mockRejectedValue(new AppError(monitorErrors.notFound));

		const { result } = await callTool(key, "edit_monitor", { monitorId: OTHER_MONITOR_ID, name: "Renamed" });

		expect(result?.isError).toBe(true);
		expect(result?.content?.[0]?.text).toBe("Monitor not found");
	});
});

describe("MCP pause_monitors", () => {
	const scopes = ["monitors:write"];

	it("returns the monitors and the failed count as JSON text", async () => {
		const key = await createKey(scopes);

		const response = await callTool(key, "pause_monitors", { monitorIds: [MONITOR_ID], pause: true });

		expect(response.result?.isError).toBe(false);
		expect(jsonOf(response)).toEqual(PAUSE_RESULT);
	});

	it.each([[true], [false]])("passes the key's team, the monitors and pause %s to the service", async (pause) => {
		const key = await createKey(scopes);

		await callTool(key, "pause_monitors", { monitorIds: [MONITOR_ID, OTHER_MONITOR_ID], pause });

		expect(bulkPauseMonitors).toHaveBeenCalledWith({ teamId, monitorIds: [MONITOR_ID, OTHER_MONITOR_ID], pause });
	});

	it("requires monitorIds and pause", async () => {
		const key = await createKey(scopes);

		const inputSchema = await inputSchemaOf(key, "pause_monitors");

		expect(inputSchema?.required).toEqual(["monitorIds", "pause"]);
	});

	it.each([
		["no pause", { monitorIds: [MONITOR_ID] }],
		["no monitors", { monitorIds: [], pause: true }],
		["101 monitors", { monitorIds: Array.from({ length: 101 }, (_value, index) => index.toString(16).padStart(24, "0")), pause: true }],
	])("rejects a call with %s without calling the service", async (_label, args) => {
		const key = await createKey(scopes);

		const response = await callTool(key, "pause_monitors", args);

		expect(isRejected(response)).toBe(true);
		expect(bulkPauseMonitors).not.toHaveBeenCalled();
	});
});

describe("MCP delete_monitor", () => {
	const scopes = ["monitors:write"];

	it("returns the deleted monitor as JSON text", async () => {
		const key = await createKey(scopes);

		const response = await callTool(key, "delete_monitor", { monitorId: MONITOR_ID });

		expect(response.result?.isError).toBe(false);
		expect(jsonOf(response)).toEqual(MONITORS[0]);
	});

	it("passes the key's team and the monitor to the service", async () => {
		const key = await createKey(scopes);

		await callTool(key, "delete_monitor", { monitorId: MONITOR_ID });

		expect(deleteMonitor).toHaveBeenCalledWith({ teamId, monitorId: MONITOR_ID });
	});

	it("rejects a call with no monitorId without calling the service", async () => {
		const key = await createKey(scopes);

		const response = await callTool(key, "delete_monitor");

		expect(isRejected(response)).toBe(true);
		expect(deleteMonitor).not.toHaveBeenCalled();
	});

	it("reports a monitor the team does not have", async () => {
		const key = await createKey(scopes);
		deleteMonitor.mockRejectedValue(new AppError(monitorErrors.notFound));

		const { result } = await callTool(key, "delete_monitor", { monitorId: OTHER_MONITOR_ID });

		expect(result?.isError).toBe(true);
		expect(result?.content?.[0]?.text).toBe("Monitor not found");
	});
});

describe("MCP monitor write tools and scopes", () => {
	const calls = [
		["create_monitor", { name: "API", type: "http", url: "https://example.com" }, createMonitor],
		["edit_monitor", { monitorId: MONITOR_ID, name: "Renamed" }, editMonitor],
		["pause_monitors", { monitorIds: [MONITOR_ID], pause: true }, bulkPauseMonitors],
		["delete_monitor", { monitorId: MONITOR_ID }, deleteMonitor],
	] as const;

	it.each(calls)("does not run %s for a key with only monitors:read", async (name, args, serviceMethod) => {
		const key = await createKey(["monitors:read"]);

		const response = await callTool(key, name, args);

		expect(isRejected(response)).toBe(true);
		expect(serviceMethod).not.toHaveBeenCalled();
	});

	it.each(calls)("logs a %s call with the tool and the key's id", async (name, args) => {
		const key = await createKey(["monitors:write"]);
		const stored = await ApiKeyModel.findOne({});

		await callTool(key, name, args);

		expect(logger.info).toHaveBeenCalledWith({ tool: name, apiKeyId: stored?._id.toString() }, "MCP write tool called");
	});
});

describe("MCP list_incidents", () => {
	const page = { sortOrder: "desc", page: 0, rowsPerPage: 25 };

	it("returns the incidents as JSON text", async () => {
		const key = await createKey(["incidents:read"]);

		const response = await callTool(key, "list_incidents", page);

		expect(response.result?.isError).toBe(false);
		expect(jsonOf(response)).toEqual(INCIDENT_PAGE);
	});

	it("passes the key's team and every filter to the service", async () => {
		const key = await createKey(["incidents:read"]);

		await callTool(key, "list_incidents", { ...page, dateRange: "week", status: true, monitorId: MONITOR_ID, resolutionType: "manual" });

		expect(getIncidentsByTeam).toHaveBeenCalledWith(teamId, "desc", "week", 0, 25, true, MONITOR_ID, "manual");
	});

	it("defaults the date range to all", async () => {
		const key = await createKey(["incidents:read"]);

		await callTool(key, "list_incidents", page);

		expect(getIncidentsByTeam).toHaveBeenCalledWith(teamId, "desc", "all", 0, 25, undefined, undefined, undefined);
	});

	it("requires sortOrder, page and rowsPerPage", async () => {
		const key = await createKey(["incidents:read"]);

		const inputSchema = await inputSchemaOf(key, "list_incidents");

		expect(inputSchema?.required).toEqual(["sortOrder", "page", "rowsPerPage"]);
	});

	it.each([
		["no page", { sortOrder: "desc", rowsPerPage: 25 }],
		["no sortOrder", { page: 0, rowsPerPage: 25 }],
		["a rowsPerPage of zero", { ...page, rowsPerPage: 0 }],
	])("rejects a call with %s without calling the service", async (_label, args) => {
		const key = await createKey(["incidents:read"]);

		const response = await callTool(key, "list_incidents", args);

		expect(isRejected(response)).toBe(true);
		expect(getIncidentsByTeam).not.toHaveBeenCalled();
	});
});

describe("MCP get_incident", () => {
	it("returns the incident as JSON text", async () => {
		const key = await createKey(["incidents:read"]);

		const response = await callTool(key, "get_incident", { incidentId: INCIDENT_ID });

		expect(response.result?.isError).toBe(false);
		expect(jsonOf(response)).toEqual(INCIDENT);
	});

	it("passes the incident and the key's team to the service", async () => {
		const key = await createKey(["incidents:read"]);

		await callTool(key, "get_incident", { incidentId: INCIDENT_ID });

		expect(getIncidentById).toHaveBeenCalledWith(INCIDENT_ID, teamId);
	});

	it("reports an incident the team does not have", async () => {
		const key = await createKey(["incidents:read"]);
		getIncidentById.mockRejectedValue(new AppError(incidentErrors.notFound));

		const { result } = await callTool(key, "get_incident", { incidentId: INCIDENT_ID });

		expect(result?.isError).toBe(true);
		expect(result?.content?.[0]?.text).toBe("Incident not found");
	});
});

describe("MCP resolve_incident", () => {
	const scopes = ["incidents:write"];

	it("returns the resolved incident as JSON text", async () => {
		const key = await createKey(scopes);

		const response = await callTool(key, "resolve_incident", { incidentId: INCIDENT_ID, comment: "Fixed the DNS record" });

		expect(response.result?.isError).toBe(false);
		expect(jsonOf(response)).toEqual(RESOLVED_INCIDENT);
	});

	it("passes the incident, the key's creator and team, the comment and the key's name to the service", async () => {
		const key = await createKey(scopes);

		await callTool(key, "resolve_incident", { incidentId: INCIDENT_ID, comment: "Fixed the DNS record" });

		expect(resolveIncident).toHaveBeenCalledWith(INCIDENT_ID, userId, teamId, "Fixed the DNS record", "API key: Agent");
	});

	it("works with no comment", async () => {
		const key = await createKey(scopes);

		const response = await callTool(key, "resolve_incident", { incidentId: INCIDENT_ID });

		expect(response.result?.isError).toBe(false);
		expect(resolveIncident).toHaveBeenCalledWith(INCIDENT_ID, userId, teamId, undefined, "API key: Agent");
	});

	it("takes the incident from the path and the comment from the body, and requires only the incident", async () => {
		const key = await createKey(scopes);

		const inputSchema = await inputSchemaOf(key, "resolve_incident");

		expect(Object.keys(inputSchema?.properties ?? {})).toEqual(["incidentId", "comment"]);
		expect(inputSchema?.required).toEqual(["incidentId"]);
	});

	it.each([
		["no incidentId", { comment: "Fixed" }],
		["a comment that is not text", { incidentId: INCIDENT_ID, comment: 5 }],
	])("rejects a call with %s without calling the service", async (_label, args) => {
		const key = await createKey(scopes);

		const response = await callTool(key, "resolve_incident", args);

		expect(isRejected(response)).toBe(true);
		expect(resolveIncident).not.toHaveBeenCalled();
	});

	it.each([
		["already resolved", incidentErrors.alreadyResolved],
		["not the team's", incidentErrors.notFound],
	])("reports an incident that is %s", async (_label, definition) => {
		const key = await createKey(scopes);
		const error = new AppError(definition);
		resolveIncident.mockRejectedValue(error);

		const { result } = await callTool(key, "resolve_incident", { incidentId: INCIDENT_ID });

		expect(result?.isError).toBe(true);
		expect(result?.content?.[0]?.text).toBe(error.message);
	});

	it.each([["incidents:read"], ["*:read"], ["monitors:write"]])("does not run for a key with only %s", async (scope) => {
		const key = await createKey([scope]);

		const response = await callTool(key, "resolve_incident", { incidentId: INCIDENT_ID });

		expect(isRejected(response)).toBe(true);
		expect(resolveIncident).not.toHaveBeenCalled();
	});

	it("logs the call with the tool and the key's id, and not its arguments", async () => {
		const key = await createKey(scopes);
		const stored = await ApiKeyModel.findOne({});

		await callTool(key, "resolve_incident", { incidentId: INCIDENT_ID, comment: "Fixed the DNS record" });

		expect(logger.info).toHaveBeenCalledWith({ tool: "resolve_incident", apiKeyId: stored?._id.toString() }, "MCP write tool called");
	});

	it("logs a call that the service rejects", async () => {
		const key = await createKey(scopes);
		resolveIncident.mockRejectedValue(new AppError(incidentErrors.notFound));

		await callTool(key, "resolve_incident", { incidentId: INCIDENT_ID });

		expect(logger.info).toHaveBeenCalledWith(expect.objectContaining({ tool: "resolve_incident" }), "MCP write tool called");
	});

	it("does not log a read tool's call", async () => {
		const key = await createKey(["incidents:read"]);

		await callTool(key, "get_incident", { incidentId: INCIDENT_ID });

		expect(logger.info).not.toHaveBeenCalledWith(expect.anything(), "MCP write tool called");
	});
});

describe("MCP list_checks", () => {
	const page = { monitorId: MONITOR_ID, sortOrder: "desc", dateRange: "day", page: 0, rowsPerPage: 25 };

	it("returns the checks as JSON text", async () => {
		const key = await createKey(["checks:read"]);

		const response = await callTool(key, "list_checks", page);

		expect(response.result?.isError).toBe(false);
		expect(jsonOf(response)).toEqual(CHECK_PAGE);
	});

	it("passes the key's team, the monitor and the filters to the service", async () => {
		const key = await createKey(["checks:read"]);

		await callTool(key, "list_checks", { ...page, filter: "down", status: false });

		expect(getChecksByMonitor).toHaveBeenCalledWith({
			teamId,
			monitorId: MONITOR_ID,
			sortOrder: "desc",
			dateRange: "day",
			filter: "down",
			page: 0,
			rowsPerPage: 25,
			status: false,
		});
	});

	it("takes the monitor from the path and the rest from the query, and requires five of them", async () => {
		const key = await createKey(["checks:read"]);

		const inputSchema = await inputSchemaOf(key, "list_checks");

		expect(Object.keys(inputSchema?.properties ?? {})).toEqual([
			"monitorId",
			"type",
			"sortOrder",
			"limit",
			"dateRange",
			"filter",
			"ack",
			"page",
			"rowsPerPage",
			"status",
			"continent",
		]);
		expect(inputSchema?.required).toEqual(["monitorId", "sortOrder", "dateRange", "page", "rowsPerPage"]);
	});

	it.each([
		["no dateRange", { monitorId: MONITOR_ID, sortOrder: "desc", page: 0, rowsPerPage: 25 }],
		["no monitorId", { sortOrder: "desc", dateRange: "day", page: 0, rowsPerPage: 25 }],
		["an invalid filter", { ...page, filter: "broken" }],
	])("rejects a call with %s without calling the service", async (_label, args) => {
		const key = await createKey(["checks:read"]);

		const response = await callTool(key, "list_checks", args);

		expect(isRejected(response)).toBe(true);
		expect(getChecksByMonitor).not.toHaveBeenCalled();
	});

	it("reports a monitor the team does not have", async () => {
		const key = await createKey(["checks:read"]);
		getChecksByMonitor.mockRejectedValue(new AppError(monitorErrors.notFound));

		const { result } = await callTool(key, "list_checks", page);

		expect(result?.isError).toBe(true);
		expect(result?.content?.[0]?.text).toBe("Monitor not found");
	});
});

describe("MCP list_maintenance_windows", () => {
	it("returns the maintenance windows as JSON text with no arguments", async () => {
		const key = await createKey(["maintenance-window:read"]);

		const response = await callTool(key, "list_maintenance_windows");

		expect(response.result?.isError).toBe(false);
		expect(jsonOf(response)).toEqual(WINDOW_PAGE);
	});

	it("reads the team from the key", async () => {
		const key = await createKey(["maintenance-window:read"]);

		await callTool(key, "list_maintenance_windows");

		expect(getMaintenanceWindowsByTeamId).toHaveBeenCalledWith(expect.objectContaining({ teamId }));
	});

	it("passes the filters to the service", async () => {
		const key = await createKey(["maintenance-window:read"]);

		await callTool(key, "list_maintenance_windows", { active: true, page: 1, rowsPerPage: 10, field: "name", order: "asc" });

		expect(getMaintenanceWindowsByTeamId).toHaveBeenCalledWith({ teamId, active: true, page: 1, rowsPerPage: 10, field: "name", order: "asc" });
	});

	it("requires nothing", async () => {
		const key = await createKey(["maintenance-window:read"]);

		const inputSchema = await inputSchemaOf(key, "list_maintenance_windows");

		expect(inputSchema?.required ?? []).toEqual([]);
	});
});

describe("MCP create_maintenance_window", () => {
	const scopes = ["maintenance-window:write"];
	const window = {
		monitors: [MONITOR_ID, OTHER_MONITOR_ID],
		name: "Deploy",
		duration: 2,
		durationUnit: "hours",
		start: "2099-01-01T02:00:00Z",
		end: "2099-01-01T04:00:00Z",
		repeat: 0,
	};

	it("returns the response's message, as the route sends no data", async () => {
		const key = await createKey(scopes);

		const { result } = await callTool(key, "create_maintenance_window", window);

		expect(result?.isError).toBe(false);
		expect(result?.content?.[0]?.text).toBe("Maintenance window created successfully");
	});

	it("passes the key's team and the window to the service, with the dates as ISO strings", async () => {
		const key = await createKey(scopes);

		await callTool(key, "create_maintenance_window", { ...window, start: "2099-01-01T03:00:00+01:00" });

		expect(createMaintenanceWindow).toHaveBeenCalledWith({
			teamId,
			monitorIDs: [MONITOR_ID, OTHER_MONITOR_ID],
			name: "Deploy",
			active: true,
			duration: 2,
			durationUnit: "hours",
			repeat: 0,
			start: "2099-01-01T02:00:00.000Z",
			end: "2099-01-01T04:00:00.000Z",
		});
	});

	it("ignores a teamId argument", async () => {
		const key = await createKey(scopes);

		const { result } = await callTool(key, "create_maintenance_window", { ...window, teamId: "another-team" });

		expect(result?.isError).toBe(false);
		expect(createMaintenanceWindow).toHaveBeenCalledWith(expect.objectContaining({ teamId }));
	});

	it("passes active false to the service", async () => {
		const key = await createKey(scopes);

		await callTool(key, "create_maintenance_window", { ...window, active: false });

		expect(createMaintenanceWindow).toHaveBeenCalledWith(expect.objectContaining({ active: false }));
	});

	it("describes the dates as text and requires everything but active and expiry", async () => {
		const key = await createKey(scopes);

		const inputSchema = await inputSchemaOf(key, "create_maintenance_window");

		expect(inputSchema?.properties).toMatchObject({ start: { type: "string" }, end: { type: "string" }, expiry: { type: "string" } });
		expect(inputSchema?.required).toEqual(["monitors", "name", "duration", "durationUnit", "start", "end", "repeat"]);
	});

	it.each([
		["an end before the start", { end: "2098-12-31T00:00:00Z" }, "End must be after start"],
		["a one-time window that ends in the past", { start: "2020-01-01T02:00:00Z", end: "2020-01-01T04:00:00Z" }, "End must be in the future"],
		["a start that is not a date", { start: "tomorrow morning" }, "start"],
		["a start given as a number", { start: 4070916000000 }, "start"],
		["no monitors", { monitors: [] }, "At least one monitor is required"],
	])("rejects %s without calling the service", async (_label, overrides, message) => {
		const key = await createKey(scopes);

		const response = await callTool(key, "create_maintenance_window", { ...window, ...overrides });

		expect(isRejected(response)).toBe(true);
		expect(JSON.stringify(response)).toContain(message);
		expect(createMaintenanceWindow).not.toHaveBeenCalled();
	});

	it("reports a monitor that is not on the team", async () => {
		const key = await createKey(scopes);
		const error = new AppError(maintenanceWindowErrors.monitorNotOnTeam);
		createMaintenanceWindow.mockRejectedValue(error);

		const { result } = await callTool(key, "create_maintenance_window", window);

		expect(result?.isError).toBe(true);
		expect(result?.content?.[0]?.text).toBe(error.message);
	});
});

describe("MCP edit_maintenance_window", () => {
	const scopes = ["maintenance-window:write"];

	it("returns the edited window as JSON text", async () => {
		const key = await createKey(scopes);

		const response = await callTool(key, "edit_maintenance_window", { id: "w1", active: false });

		expect(response.result?.isError).toBe(false);
		expect(jsonOf(response)).toEqual(WINDOW);
	});

	it("passes the window, the key's team and only the fields sent to the service", async () => {
		const key = await createKey(scopes);

		await callTool(key, "edit_maintenance_window", { id: "w1", name: "Database upgrade", end: "2099-01-01T05:00:00Z" });

		expect(editMaintenanceWindow).toHaveBeenCalledWith({ id: "w1", teamId, body: { name: "Database upgrade", end: "2099-01-01T05:00:00.000Z" } });
	});

	it("keeps the id and an unknown argument out of the body", async () => {
		const key = await createKey(scopes);

		const { result } = await callTool(key, "edit_maintenance_window", { id: "w1", active: false, teamId: "another-team" });

		expect(result?.isError).toBe(false);
		expect(editMaintenanceWindow).toHaveBeenCalledWith({ id: "w1", teamId, body: { active: false } });
	});

	it("requires only id", async () => {
		const key = await createKey(scopes);

		const inputSchema = await inputSchemaOf(key, "edit_maintenance_window");

		expect(inputSchema?.required).toEqual(["id"]);
		expect(inputSchema?.properties).toMatchObject({ start: { type: "string" }, end: { type: "string" } });
	});

	it.each([
		["no id", { active: false }],
		["an end before the start", { id: "w1", start: "2099-01-01T04:00:00Z", end: "2099-01-01T02:00:00Z" }],
		["no monitors", { id: "w1", monitors: [] }],
	])("rejects a call with %s without calling the service", async (_label, args) => {
		const key = await createKey(scopes);

		const response = await callTool(key, "edit_maintenance_window", args);

		expect(isRejected(response)).toBe(true);
		expect(editMaintenanceWindow).not.toHaveBeenCalled();
	});

	it.each([
		["a window the team does not have", maintenanceWindowErrors.notFound],
		["an end that is no longer after the stored start", maintenanceWindowErrors.endNotAfterStart],
		["a one-time window moved into the past", maintenanceWindowErrors.endInPast],
	])("reports %s", async (_label, definition) => {
		const key = await createKey(scopes);
		const error = new AppError(definition);
		editMaintenanceWindow.mockRejectedValue(error);

		const { result } = await callTool(key, "edit_maintenance_window", { id: "w1", end: "2099-01-01T05:00:00Z" });

		expect(result?.isError).toBe(true);
		expect(result?.content?.[0]?.text).toBe(error.message);
	});
});

describe("MCP delete_maintenance_window", () => {
	const scopes = ["maintenance-window:write"];

	it("returns the response's message, as the route sends no data", async () => {
		const key = await createKey(scopes);

		const { result } = await callTool(key, "delete_maintenance_window", { id: "w1" });

		expect(result?.isError).toBe(false);
		expect(result?.content?.[0]?.text).toBe("Maintenance window deleted successfully");
	});

	it("passes the window and the key's team to the service", async () => {
		const key = await createKey(scopes);

		await callTool(key, "delete_maintenance_window", { id: "w1" });

		expect(deleteMaintenanceWindow).toHaveBeenCalledWith({ id: "w1", teamId });
	});

	it("rejects a call with no id without calling the service", async () => {
		const key = await createKey(scopes);

		const response = await callTool(key, "delete_maintenance_window");

		expect(isRejected(response)).toBe(true);
		expect(deleteMaintenanceWindow).not.toHaveBeenCalled();
	});

	it("reports a window the team does not have", async () => {
		const key = await createKey(scopes);
		const error = new AppError(maintenanceWindowErrors.notFound);
		deleteMaintenanceWindow.mockRejectedValue(error);

		const { result } = await callTool(key, "delete_maintenance_window", { id: "another-teams-window" });

		expect(result?.isError).toBe(true);
		expect(result?.content?.[0]?.text).toBe(error.message);
	});
});

describe("MCP maintenance window write tools and scopes", () => {
	const window = {
		monitors: [MONITOR_ID],
		name: "Deploy",
		duration: 2,
		durationUnit: "hours",
		start: "2099-01-01T02:00:00Z",
		end: "2099-01-01T04:00:00Z",
		repeat: 0,
	};
	const calls = [
		["create_maintenance_window", window, createMaintenanceWindow],
		["edit_maintenance_window", { id: "w1", active: false }, editMaintenanceWindow],
		["delete_maintenance_window", { id: "w1" }, deleteMaintenanceWindow],
	] as const;

	it.each(calls)("does not run %s for a key with only maintenance-window:read", async (name, args, serviceMethod) => {
		const key = await createKey(["maintenance-window:read"]);

		const response = await callTool(key, name, args);

		expect(isRejected(response)).toBe(true);
		expect(serviceMethod).not.toHaveBeenCalled();
	});

	it.each(calls)("logs a %s call with the tool and the key's id", async (name, args) => {
		const key = await createKey(["maintenance-window:write"]);
		const stored = await ApiKeyModel.findOne({});

		await callTool(key, name, args);

		expect(logger.info).toHaveBeenCalledWith({ tool: name, apiKeyId: stored?._id.toString() }, "MCP write tool called");
	});
});

describe("MCP incident, check and maintenance window tools and scopes", () => {
	it.each([
		["list_incidents", { sortOrder: "desc", page: 0, rowsPerPage: 25 }, getIncidentsByTeam],
		["get_incident", { incidentId: INCIDENT_ID }, getIncidentById],
		["list_checks", { monitorId: MONITOR_ID, sortOrder: "desc", dateRange: "day", page: 0, rowsPerPage: 25 }, getChecksByMonitor],
		["list_maintenance_windows", {}, getMaintenanceWindowsByTeamId],
	])("does not run %s for a key with only monitors:read", async (name, args, serviceMethod) => {
		const key = await createKey(["monitors:read"]);

		const response = await callTool(key, name, args);

		expect(isRejected(response)).toBe(true);
		expect(serviceMethod).not.toHaveBeenCalled();
	});
});

describe("MCP notification channel read tools", () => {
	const scopes = ["notifications:read"];

	it("offers a key with notifications:write the read tools too, because write includes read", async () => {
		const key = await createKey(["notifications:write"]);

		const { result } = await rpc(key, "tools/list");

		expect((result?.tools ?? []).map((tool) => tool.name).sort()).toEqual([...NOTIFICATION_TOOLS, ...NOTIFICATION_WRITE_TOOLS].sort());
	});

	it("marks both tools read-only", async () => {
		const key = await createKey(scopes);

		const { result } = await rpc(key, "tools/list");

		expect(result?.tools?.map((tool) => tool.annotations)).toEqual([{ readOnlyHint: true }, { readOnlyHint: true }]);
	});

	it("lists the team's channels as JSON text", async () => {
		const key = await createKey(scopes);

		const response = await callTool(key, "list_notification_channels");

		expect(response.result?.isError).toBe(false);
		expect(jsonOf(response)).toEqual(CHANNELS);
		expect(findNotificationsByTeamId).toHaveBeenCalledWith(teamId);
	});

	it("takes no input to list channels", async () => {
		const key = await createKey(scopes);

		const inputSchema = await inputSchemaOf(key, "list_notification_channels");

		expect(inputSchema?.properties).toEqual({});
	});

	it("gets one channel by id for the key's team", async () => {
		const key = await createKey(scopes);

		const response = await callTool(key, "get_notification_channel", { id: "n1" });

		expect(jsonOf(response)).toEqual(CHANNELS[0]);
		expect(findNotificationById).toHaveBeenCalledWith("n1", teamId);
	});

	it("requires id to get a channel", async () => {
		const key = await createKey(scopes);

		const inputSchema = await inputSchemaOf(key, "get_notification_channel");
		const response = await callTool(key, "get_notification_channel", {});

		expect(inputSchema?.required).toEqual(["id"]);
		expect(isRejected(response)).toBe(true);
		expect(findNotificationById).not.toHaveBeenCalled();
	});

	it("reports a channel the team does not have", async () => {
		const key = await createKey(scopes);
		findNotificationById.mockRejectedValue(new AppError(notificationErrors.notFound));

		const { result } = await callTool(key, "get_notification_channel", { id: "another-teams-channel" });

		expect(result?.isError).toBe(true);
		expect(result?.content?.[0]?.text).toBe("Notification not found");
	});

	it("refuses to call a read tool with a key that lacks the scope", async () => {
		const key = await createKey(["monitors:read"]);

		const response = await callTool(key, "list_notification_channels");

		expect(isRejected(response)).toBe(true);
		expect(findNotificationsByTeamId).not.toHaveBeenCalled();
	});
});

describe("MCP notification channel write tools", () => {
	const scopes = ["notifications:write"];

	it("offers none of them to a key with only notifications:read", async () => {
		const key = await createKey(["notifications:read"]);

		const { result } = await rpc(key, "tools/list");

		expect(result?.tools?.map((tool) => tool.name)).toEqual(NOTIFICATION_TOOLS);
	});

	it("marks only the delete tool destructive", async () => {
		const key = await createKey(scopes);

		const { result } = await rpc(key, "tools/list");

		const hints = Object.fromEntries(changingTools(result?.tools).map((tool) => [tool.name, tool.annotations]));
		expect(hints).toEqual({
			create_notification_channel: { readOnlyHint: false, destructiveHint: false },
			test_monitor_notifications: { readOnlyHint: false, destructiveHint: false },
			test_notification_channel: { readOnlyHint: false, destructiveHint: false },
			delete_notification_channel: { readOnlyHint: false, destructiveHint: true },
			edit_notification_channel: { readOnlyHint: false, destructiveHint: false },
		});
	});

	it("edits a channel with the id as the path parameter and the rest as the body", async () => {
		const key = await createKey(scopes);

		const response = await callTool(key, "edit_notification_channel", { id: "n1", type: "slack", notificationName: "Renamed" });

		expect(response.result?.isError).toBe(false);
		expect(jsonOf(response)).toEqual(CHANNELS[0]);
		expect(mergeWithStored).toHaveBeenCalledWith("n1", teamId, { type: "slack", notificationName: "Renamed" });
		expect(updateNotificationById).toHaveBeenCalledWith("n1", teamId, expect.objectContaining({ type: "slack" }));
	});

	it("requires id and type to edit a channel", async () => {
		const key = await createKey(scopes);

		const inputSchema = await inputSchemaOf(key, "edit_notification_channel");

		expect(inputSchema?.required).toEqual(["id", "type"]);
		expect(Object.keys(inputSchema?.properties ?? {})).toEqual(expect.arrayContaining(["notificationName", "webhookUrl", "clearAccessToken"]));
	});

	it.each([
		["no id", { type: "slack" }],
		["no type", { id: "n1", notificationName: "Renamed" }],
		["an access token with clearAccessToken", { id: "n1", type: "ntfy", accessToken: "next-token", clearAccessToken: true }],
	])("rejects an edit with %s without calling the service", async (_label, args) => {
		const key = await createKey(scopes);

		const response = await callTool(key, "edit_notification_channel", args);

		expect(isRejected(response)).toBe(true);
		expect(mergeWithStored).not.toHaveBeenCalled();
		expect(updateNotificationById).not.toHaveBeenCalled();
	});

	it("reports an edit the channel type's rules refuse, and writes nothing", async () => {
		const key = await createKey(scopes);
		mergeWithStored.mockResolvedValue({ type: "telegram", notificationName: "Telegram", address: "-100" });

		const { result } = await callTool(key, "edit_notification_channel", { id: "n1", type: "telegram" });

		expect(result?.isError).toBe(true);
		expect(result?.content?.[0]?.text).toContain("accessToken");
		expect(updateNotificationById).not.toHaveBeenCalled();
	});

	it("deletes a channel for the key's team and returns the message", async () => {
		const key = await createKey(scopes);

		const response = await callTool(key, "delete_notification_channel", { id: "n1" });

		expect(response.result?.isError).toBe(false);
		expect(response.result?.content?.[0]?.text).toBe("Notification deleted successfully");
		expect(deleteNotificationById).toHaveBeenCalledWith("n1", teamId);
	});

	it("reports a delete of a channel the team does not have", async () => {
		const key = await createKey(scopes);
		deleteNotificationById.mockRejectedValue(new AppError(notificationErrors.notFound));

		const { result } = await callTool(key, "delete_notification_channel", { id: "another-teams-channel" });

		expect(result?.isError).toBe(true);
		expect(result?.content?.[0]?.text).toBe("Notification not found");
	});

	it("tests a saved channel by id, with the id in the body", async () => {
		const key = await createKey(scopes);

		const response = await callTool(key, "test_notification_channel", { id: "n1", type: "slack" });

		expect(response.result?.isError).toBe(false);
		expect(response.result?.content?.[0]?.text).toBe("Notification sent successfully");
		expect(mergeWithStored).toHaveBeenCalledWith("n1", teamId, { type: "slack" });
		expect(sendTestNotification).toHaveBeenCalledWith(expect.objectContaining({ webhookUrl: "https://hooks.example.com/stored" }));
	});

	it("tests unsaved settings without reading a stored channel", async () => {
		const key = await createKey(scopes);

		await callTool(key, "test_notification_channel", { type: "slack", notificationName: "Trial", webhookUrl: "https://hooks.example.com/trial" });

		expect(mergeWithStored).not.toHaveBeenCalled();
		expect(sendTestNotification).toHaveBeenCalledWith(expect.objectContaining({ webhookUrl: "https://hooks.example.com/trial" }));
	});

	it("requires only type to test a channel", async () => {
		const key = await createKey(scopes);

		const inputSchema = await inputSchemaOf(key, "test_notification_channel");

		expect(inputSchema?.required).toEqual(["type"]);
		expect(Object.keys(inputSchema?.properties ?? {})).toContain("id");
	});

	it("reports a test whose send fails as an error with the reason", async () => {
		const key = await createKey(scopes);
		sendTestNotification.mockResolvedValue(false);

		const { result } = await callTool(key, "test_notification_channel", { id: "n1", type: "slack" });

		expect(result?.isError).toBe(true);
		expect(result?.content?.[0]?.text).toBe("Notification could not be sent — check the destination details.");
	});

	it("reports a provider's own reason when the test send throws one", async () => {
		const key = await createKey(scopes);
		sendTestNotification.mockRejectedValue(new AppError(notificationErrors.noneConfigured, { message: "Email is not configured" }));

		const { result } = await callTool(key, "test_notification_channel", { id: "n1", type: "slack" });

		expect(result?.isError).toBe(true);
		expect(result?.content?.[0]?.text).toBe("Email is not configured");
	});

	it("tests every channel on a monitor of the key's team", async () => {
		const key = await createKey(scopes);

		const response = await callTool(key, "test_monitor_notifications", { monitorId: MONITOR_ID });

		expect(response.result?.isError).toBe(false);
		expect(response.result?.content?.[0]?.text).toBe("All notifications sent successfully");
		expect(findMonitorForTest).toHaveBeenCalledWith(MONITOR_ID, teamId);
		expect(testAllNotifications).toHaveBeenCalledWith(["n1", "n2"]);
	});

	it("reports a monitor with no channels, and sends nothing", async () => {
		const key = await createKey(scopes);
		findMonitorForTest.mockResolvedValue({ id: MONITOR_ID, notifications: [] });

		const { result } = await callTool(key, "test_monitor_notifications", { monitorId: MONITOR_ID });

		expect(result?.isError).toBe(true);
		expect(result?.content?.[0]?.text).toBe("The monitor has no notifications");
		expect(testAllNotifications).not.toHaveBeenCalled();
	});

	it("reports a failed test of every channel as an error", async () => {
		const key = await createKey(scopes);
		testAllNotifications.mockResolvedValue(false);

		const { result } = await callTool(key, "test_monitor_notifications", { monitorId: MONITOR_ID });

		expect(result?.isError).toBe(true);
		expect(result?.content?.[0]?.text).toBe("One or more notifications could not be sent — check each channel's details.");
	});

	it("does not hide a failed test of every channel behind an internal error", async () => {
		const key = await createKey(scopes);
		testAllNotifications.mockResolvedValue(false);

		const { result } = await callTool(key, "test_monitor_notifications", { monitorId: MONITOR_ID });

		expect(result?.content?.[0]?.text).not.toBe("Internal server error");
		expect(logger.error).not.toHaveBeenCalled();
	});

	it.each([
		["edit_notification_channel", { id: "n1", type: "slack" }],
		["delete_notification_channel", { id: "n1" }],
		["test_notification_channel", { id: "n1", type: "slack" }],
		["test_monitor_notifications", { monitorId: MONITOR_ID }],
	])("writes a call to %s to the audit log", async (name, args) => {
		const key = await createKey(scopes);

		await callTool(key, name, args);

		expect(logger.info).toHaveBeenCalledWith(expect.objectContaining({ tool: name }), "MCP write tool called");
	});

	it("refuses to call a write tool with a key that has only the read scope", async () => {
		const key = await createKey(["notifications:read"]);

		const response = await callTool(key, "delete_notification_channel", { id: "n1" });

		expect(isRejected(response)).toBe(true);
		expect(deleteNotificationById).not.toHaveBeenCalled();
	});
});

describe("MCP create_notification_channel", () => {
	const scopes = ["notifications:write"];

	it("takes one object with no union at the top level", async () => {
		const key = await createKey(scopes);

		const inputSchema = await inputSchemaOf(key, "create_notification_channel");

		expect(inputSchema?.type).toBe("object");
		expect(inputSchema).not.toHaveProperty("oneOf");
		expect(inputSchema).not.toHaveProperty("anyOf");
		expect(inputSchema?.required).toEqual(["type", "notificationName"]);
	});

	it("says on its type input what each channel type needs", async () => {
		const key = await createKey(scopes);

		const inputSchema = await inputSchemaOf(key, "create_notification_channel");
		const type = inputSchema?.properties?.type as { description?: string; enum?: string[] };

		expect(type.enum).toEqual(expect.arrayContaining(["slack", "telegram", "ntfy"]));
		expect(type.description).toContain("telegram needs address (the chat id), accessToken (the bot token)");
		for (const channel of type.enum ?? []) {
			expect(type.description).toContain(`${channel} needs `);
		}
	});

	it("carries the same description on the edit and test tools", async () => {
		const key = await createKey(scopes);

		const create = await inputSchemaOf(key, "create_notification_channel");
		const edit = await inputSchemaOf(key, "edit_notification_channel");
		const test = await inputSchemaOf(key, "test_notification_channel");

		const describe = (schema: typeof create) => (schema?.properties?.type as { description?: string }).description;
		expect(describe(edit)).toBe(describe(create));
		expect(describe(test)).toBe(describe(create));
	});

	it("creates a slack channel for the key's team from the fields sent", async () => {
		const key = await createKey(scopes);
		const stored = await ApiKeyModel.findOne({});

		const response = await callTool(key, "create_notification_channel", {
			type: "slack",
			notificationName: "#alerts",
			webhookUrl: "https://hooks.example.com/x",
		});

		expect(response.result?.isError).toBe(false);
		expect(jsonOf(response)).toEqual(CHANNELS[0]);
		expect(createNotification).toHaveBeenCalledWith(
			{ type: "slack", notificationName: "#alerts", webhookUrl: "https://hooks.example.com/x" },
			stored?.createdBy.toString(),
			teamId
		);
	});

	it("drops a field the chosen type does not use", async () => {
		const key = await createKey(scopes);

		await callTool(key, "create_notification_channel", {
			type: "slack",
			notificationName: "#alerts",
			webhookUrl: "https://hooks.example.com/x",
			address: "stray",
			topic: "stray",
		});

		const [body] = createNotification.mock.calls[0] as [Record<string, unknown>];
		expect(body).toEqual({ type: "slack", notificationName: "#alerts", webhookUrl: "https://hooks.example.com/x" });
	});

	it.each([
		["no type", { notificationName: "x" }],
		["no notificationName", { type: "slack", webhookUrl: "https://hooks.example.com/x" }],
		["a type that is not a channel", { type: "carrier_pigeon", notificationName: "x" }],
		["a telegram channel with no bot token", { type: "telegram", notificationName: "Telegram", address: "-100" }],
		["a telegram channel with an empty bot token", { type: "telegram", notificationName: "Telegram", address: "-100", accessToken: "" }],
		["a slack channel whose webhookUrl is not a URL", { type: "slack", notificationName: "#alerts", webhookUrl: "not-a-url" }],
	])("rejects %s without creating anything", async (_label, args) => {
		const key = await createKey(scopes);

		const response = await callTool(key, "create_notification_channel", args);

		expect(isRejected(response)).toBe(true);
		expect(createNotification).not.toHaveBeenCalled();
	});

	it("tells the agent which field the chosen type is missing", async () => {
		const key = await createKey(scopes);

		const { result } = await callTool(key, "create_notification_channel", {
			type: "telegram",
			notificationName: "Telegram",
			address: "-100",
			accessToken: "",
		});

		expect(result?.isError).toBe(true);
		expect(result?.content?.[0]?.text).toContain("Bot token is required");
	});

	it("writes the call to the audit log", async () => {
		const key = await createKey(scopes);

		await callTool(key, "create_notification_channel", { type: "slack", notificationName: "#alerts", webhookUrl: "https://hooks.example.com/x" });

		expect(logger.info).toHaveBeenCalledWith(expect.objectContaining({ tool: "create_notification_channel" }), "MCP write tool called");
	});
});

describe("MCP update_monitor_notifications", () => {
	const scopes = ["monitors:write"];

	it("is offered to a key with monitors:write and not to one with notifications:write", async () => {
		const monitorKey = await createKey(scopes);
		const notificationKey = await createKey(["notifications:write"]);

		const forMonitors = await rpc(monitorKey, "tools/list");
		const forNotifications = await rpc(notificationKey, "tools/list");

		expect(forMonitors.result?.tools?.map((tool) => tool.name)).toContain("update_monitor_notifications");
		expect(forNotifications.result?.tools?.map((tool) => tool.name)).not.toContain("update_monitor_notifications");
	});

	it("requires monitorIds, notificationIds and action", async () => {
		const key = await createKey(scopes);

		const inputSchema = await inputSchemaOf(key, "update_monitor_notifications");

		expect(inputSchema?.required).toEqual(["monitorIds", "notificationIds", "action"]);
	});

	it("attaches the team's channels to the monitors and reports how many changed", async () => {
		const key = await createKey(scopes);

		const response = await callTool(key, "update_monitor_notifications", {
			monitorIds: [MONITOR_ID, OTHER_MONITOR_ID],
			notificationIds: ["n1"],
			action: "add",
		});

		expect(response.result?.isError).toBe(false);
		expect(jsonOf(response)).toEqual({ modifiedCount: 2 });
		expect(updateMonitorNotifications).toHaveBeenCalledWith({
			teamId,
			monitorIds: [MONITOR_ID, OTHER_MONITOR_ID],
			notificationIds: ["n1"],
			action: "add",
		});
	});

	it("refuses a channel id that is not the team's, and changes nothing", async () => {
		const key = await createKey(scopes);

		const { result } = await callTool(key, "update_monitor_notifications", {
			monitorIds: [MONITOR_ID],
			notificationIds: ["another-teams"],
			action: "add",
		});

		expect(result?.isError).toBe(true);
		expect(result?.content?.[0]?.text).toContain("another-teams");
		expect(updateMonitorNotifications).not.toHaveBeenCalled();
	});

	it.each([
		["an action outside add, remove and set", { monitorIds: [MONITOR_ID], notificationIds: ["n1"], action: "replace" }],
		["no monitors", { monitorIds: [], notificationIds: ["n1"], action: "add" }],
		["no channels to add", { monitorIds: [MONITOR_ID], notificationIds: [], action: "add" }],
	])("rejects %s without calling the service", async (_label, args) => {
		const key = await createKey(scopes);

		const response = await callTool(key, "update_monitor_notifications", args);

		expect(isRejected(response)).toBe(true);
		expect(updateMonitorNotifications).not.toHaveBeenCalled();
	});

	it("accepts an empty channel list with set, which detaches every channel", async () => {
		const key = await createKey(scopes);

		const response = await callTool(key, "update_monitor_notifications", { monitorIds: [MONITOR_ID], notificationIds: [], action: "set" });

		expect(response.result?.isError).toBe(false);
		expect(updateMonitorNotifications).toHaveBeenCalledWith({ teamId, monitorIds: [MONITOR_ID], notificationIds: [], action: "set" });
	});
});

describe("MCP tag tools", () => {
	it("marks the read tools read-only and only the delete tool destructive", async () => {
		const key = await createKey(["tags:read", "tags:write"]);

		const { result } = await rpc(key, "tools/list");

		const hints = Object.fromEntries((result?.tools ?? []).map((tool) => [tool.name, tool.annotations]));
		expect(hints).toEqual({
			create_tag: { readOnlyHint: false, destructiveHint: false },
			list_tags: { readOnlyHint: true },
			get_tag: { readOnlyHint: true },
			edit_tag: { readOnlyHint: false, destructiveHint: false },
			delete_tag: { readOnlyHint: false, destructiveHint: true },
		});
	});

	it("lists the team's tags as JSON text", async () => {
		const key = await createKey(["tags:read"]);

		const response = await callTool(key, "list_tags");

		expect(response.result?.isError).toBe(false);
		expect(jsonOf(response)).toEqual(TAGS);
		expect(getTagsByTeamId).toHaveBeenCalledWith(teamId);
	});

	it("gets one tag by id with a read-only key", async () => {
		const key = await createKey(["*:read"]);

		const response = await callTool(key, "get_tag", { id: "t1" });

		expect(jsonOf(response)).toEqual(TAGS[0]);
		expect(getTag).toHaveBeenCalledWith("t1", teamId);
	});

	it("requires id to get a tag", async () => {
		const key = await createKey(["tags:read"]);

		const inputSchema = await inputSchemaOf(key, "get_tag");

		expect(inputSchema?.required).toEqual(["id"]);
	});

	it("reports a tag the team does not have", async () => {
		const key = await createKey(["tags:read"]);
		getTag.mockRejectedValue(new AppError(tagErrors.notFound));

		const { result } = await callTool(key, "get_tag", { id: "another-teams-tag" });

		expect(result?.isError).toBe(true);
		expect(result?.content?.[0]?.text).toBe("Tag not found");
	});

	it("creates a tag from name and color for the key's team", async () => {
		const key = await createKey(["tags:write"]);

		const response = await callTool(key, "create_tag", { name: "production", color: "#13715B" });

		expect(response.result?.isError).toBe(false);
		expect(jsonOf(response)).toEqual(TAGS[0]);
		expect(createTag).toHaveBeenCalledWith({ name: "production", color: "#13715B" }, teamId);
	});

	it("requires only name to create a tag", async () => {
		const key = await createKey(["tags:write"]);

		const inputSchema = await inputSchemaOf(key, "create_tag");
		await callTool(key, "create_tag", { name: "staging" });

		expect(inputSchema?.required).toEqual(["name"]);
		expect(createTag).toHaveBeenCalledWith({ name: "staging" }, teamId);
	});

	it.each([
		["no name", {}],
		["an empty name", { name: "" }],
		["a color that is not 6-digit hex", { name: "production", color: "green" }],
		["a 3-digit hex color", { name: "production", color: "#1a7" }],
	])("rejects a create with %s without calling the service", async (_label, args) => {
		const key = await createKey(["tags:write"]);

		const response = await callTool(key, "create_tag", args);

		expect(isRejected(response)).toBe(true);
		expect(createTag).not.toHaveBeenCalled();
	});

	it("reports a name that is already taken", async () => {
		const key = await createKey(["tags:write"]);
		createTag.mockRejectedValue(new AppError(tagErrors.nameTaken));

		const { result } = await callTool(key, "create_tag", { name: "production" });

		expect(result?.isError).toBe(true);
		expect(result?.content?.[0]?.text).toBe("A tag with that name already exists");
	});

	it("edits a tag with the id as the path parameter and the rest as the body", async () => {
		const key = await createKey(["tags:write"]);

		const response = await callTool(key, "edit_tag", { id: "t1", name: "prod", color: "#000000" });

		expect(jsonOf(response)).toEqual(TAGS[0]);
		expect(updateTag).toHaveBeenCalledWith("t1", teamId, { name: "prod", color: "#000000" });
	});

	it("requires id and name to edit a tag", async () => {
		const key = await createKey(["tags:write"]);

		const inputSchema = await inputSchemaOf(key, "edit_tag");
		const response = await callTool(key, "edit_tag", { id: "t1", color: "#000000" });

		expect(inputSchema?.required).toEqual(["id", "name"]);
		expect(isRejected(response)).toBe(true);
		expect(updateTag).not.toHaveBeenCalled();
	});

	it("reports an edit of a tag the team does not have", async () => {
		const key = await createKey(["tags:write"]);
		updateTag.mockRejectedValue(new AppError(tagErrors.notFound));

		const { result } = await callTool(key, "edit_tag", { id: "another-teams-tag", name: "prod" });

		expect(result?.isError).toBe(true);
		expect(result?.content?.[0]?.text).toBe("Tag not found");
	});

	it("deletes a tag for the key's team and returns the message", async () => {
		const key = await createKey(["tags:write"]);

		const response = await callTool(key, "delete_tag", { id: "t1" });

		expect(response.result?.isError).toBe(false);
		expect(response.result?.content?.[0]?.text).toBe("Tag deleted successfully");
		expect(deleteTag).toHaveBeenCalledWith("t1", teamId);
	});

	it.each([
		["create_tag", { name: "production" }],
		["edit_tag", { id: "t1", name: "prod" }],
		["delete_tag", { id: "t1" }],
	])("writes a call to %s to the audit log", async (name, args) => {
		const key = await createKey(["tags:write"]);

		await callTool(key, name, args);

		expect(logger.info).toHaveBeenCalledWith(expect.objectContaining({ tool: name }), "MCP write tool called");
	});

	it("does not write a read to the audit log", async () => {
		const key = await createKey(["tags:read"]);

		await callTool(key, "list_tags");

		expect(logger.info).not.toHaveBeenCalledWith(expect.anything(), "MCP write tool called");
	});

	it("refuses to call a write tool with a key that has only the read scope", async () => {
		const key = await createKey(["tags:read"]);

		const response = await callTool(key, "delete_tag", { id: "t1" });

		expect(isRejected(response)).toBe(true);
		expect(deleteTag).not.toHaveBeenCalled();
	});
});

describe("MCP status page tools", () => {
	const read = ["status-page:read"];
	const write = ["status-page:write"];

	it("marks the list tool read-only and only the delete tool destructive", async () => {
		const key = await createKey([...read, ...write]);

		const { result } = await rpc(key, "tools/list");

		const hints = Object.fromEntries((result?.tools ?? []).map((tool) => [tool.name, tool.annotations]));
		expect(hints).toEqual({
			list_status_pages: { readOnlyHint: true },
			create_status_page: { readOnlyHint: false, destructiveHint: false },
			edit_status_page: { readOnlyHint: false, destructiveHint: false },
			delete_status_page: { readOnlyHint: false, destructiveHint: true },
		});
	});

	it("lists the team's status pages as JSON text", async () => {
		const key = await createKey(read);

		const response = await callTool(key, "list_status_pages");

		expect(response.result?.isError).toBe(false);
		expect(jsonOf(response)).toEqual(STATUS_PAGES);
		expect(getStatusPagesByTeamId).toHaveBeenCalledWith(teamId);
	});

	it("offers no file input on the create or edit tool", async () => {
		const key = await createKey(write);

		const create = await inputSchemaOf(key, "create_status_page");
		const edit = await inputSchemaOf(key, "edit_status_page");

		expect(Object.keys(create?.properties ?? {})).not.toContain("logo");
		expect(Object.keys(edit?.properties ?? {})).not.toContain("logo");
		expect(Object.keys(create?.properties ?? {})).toEqual(expect.arrayContaining(["companyName", "url", "monitors", "removeLogo"]));
	});

	it("requires the six fields the server needs to create a page, and id as well to edit one", async () => {
		const key = await createKey(write);

		const create = await inputSchemaOf(key, "create_status_page");
		const edit = await inputSchemaOf(key, "edit_status_page");

		const needed = ["type", "companyName", "url", "monitors", "isPublished", "showUptimePercentage"];
		expect(create?.required).toEqual(needed);
		expect(edit?.required).toEqual(["id", ...needed]);
	});

	it("creates a page for the key's team and user, with no file", async () => {
		const key = await createKey(write);
		const stored = await ApiKeyModel.findOne({});

		const response = await callTool(key, "create_status_page", STATUS_PAGE_BODY);

		expect(response.result?.isError).toBe(false);
		expect(jsonOf(response)).toEqual(STATUS_PAGES[0]);
		expect(createStatusPage).toHaveBeenCalledWith(
			stored?.createdBy.toString(),
			teamId,
			undefined,
			expect.objectContaining({ companyName: "Acme", url: "acme", monitors: [MONITOR_OBJECT_ID], isPublished: true })
		);
	});

	it.each([
		["one value", "uptime", ["uptime"]],
		["a list", ["uptime", "infrastructure"], ["uptime", "infrastructure"]],
	])("passes type to the service as a list when it is sent as %s", async (_label, type, expected) => {
		const key = await createKey(write);

		await callTool(key, "create_status_page", { ...STATUS_PAGE_BODY, type });

		const [, , , body] = createStatusPage.mock.calls[0] as [string, string, unknown, { type: string[] }];
		expect(body.type).toEqual(expected);
	});

	it.each([
		["a url with a space", { ...STATUS_PAGE_BODY, url: "acme status" }],
		["no monitors", { ...STATUS_PAGE_BODY, monitors: [] }],
		["a monitor id that is not an id", { ...STATUS_PAGE_BODY, monitors: ["m1"] }],
		["no companyName", { ...STATUS_PAGE_BODY, companyName: "" }],
		["no isPublished", { type: "uptime", companyName: "Acme", url: "acme", monitors: [MONITOR_OBJECT_ID], showUptimePercentage: true }],
		["no showUptimePercentage", { type: "uptime", companyName: "Acme", url: "acme", monitors: [MONITOR_OBJECT_ID], isPublished: true }],
		["an isPublished that is not true or false", { ...STATUS_PAGE_BODY, isPublished: "yes" }],
		["custom CSS that loads an external file", { ...STATUS_PAGE_BODY, customCSS: "@import url(https://example.com/x.css);" }],
	])("rejects a create with %s without calling the service", async (_label, args) => {
		const key = await createKey(write);

		const response = await callTool(key, "create_status_page", args);

		expect(isRejected(response)).toBe(true);
		expect(createStatusPage).not.toHaveBeenCalled();
	});

	it("accepts the two required booleans as text, as a form upload sends them", async () => {
		const key = await createKey(write);

		await callTool(key, "create_status_page", { ...STATUS_PAGE_BODY, isPublished: "false", showUptimePercentage: "true" });

		const [, , , body] = createStatusPage.mock.calls[0] as [string, string, unknown, Record<string, unknown>];
		expect(body).toMatchObject({ isPublished: false, showUptimePercentage: true });
	});

	it("does not require a status page's optional booleans", async () => {
		const key = await createKey(write);

		const create = await inputSchemaOf(key, "create_status_page");

		for (const field of ["showCharts", "showAdminLoginLink", "showInfrastructure"]) {
			expect(create?.required).not.toContain(field);
			expect(Object.keys(create?.properties ?? {})).toContain(field);
		}
	});

	it("edits a page with the id as the path parameter and the rest as the body, with no file", async () => {
		const key = await createKey(write);

		const response = await callTool(key, "edit_status_page", { id: "s1", ...STATUS_PAGE_BODY, companyName: "Acme Inc" });

		expect(jsonOf(response)).toEqual(STATUS_PAGES[0]);
		const [id, team, file, body] = updateStatusPage.mock.calls[0] as [string, string, unknown, Record<string, unknown>];
		expect([id, team, file]).toEqual(["s1", teamId, undefined]);
		expect(body).toMatchObject({ companyName: "Acme Inc", url: "acme" });
		expect(body).not.toHaveProperty("id");
	});

	it("passes removeLogo to the service as text", async () => {
		const key = await createKey(write);

		await callTool(key, "edit_status_page", { id: "s1", ...STATUS_PAGE_BODY, removeLogo: "true" });

		const [, , , body] = updateStatusPage.mock.calls[0] as [string, string, unknown, Record<string, unknown>];
		expect(body.removeLogo).toBe("true");
	});

	it("rejects an edit that leaves out a required field, without calling the service", async () => {
		const key = await createKey(write);

		const response = await callTool(key, "edit_status_page", { id: "s1", companyName: "Acme Inc" });

		expect(isRejected(response)).toBe(true);
		expect(updateStatusPage).not.toHaveBeenCalled();
	});

	it("reports an edit of a page the team does not have", async () => {
		const key = await createKey(write);
		updateStatusPage.mockRejectedValue(new AppError(statusPageErrors.notFound));

		const { result } = await callTool(key, "edit_status_page", { id: "another-teams-page", ...STATUS_PAGE_BODY });

		expect(result?.isError).toBe(true);
		expect(result?.content?.[0]?.text).toBe("Status page not found");
	});

	it("deletes a page for the key's team and returns the message", async () => {
		const key = await createKey(write);

		const response = await callTool(key, "delete_status_page", { id: "s1" });

		expect(response.result?.isError).toBe(false);
		expect(response.result?.content?.[0]?.text).toBe("Status page deleted successfully");
		expect(deleteStatusPage).toHaveBeenCalledWith("s1", teamId);
	});

	it("reports a delete of a page the team does not have", async () => {
		const key = await createKey(write);
		deleteStatusPage.mockRejectedValue(new AppError(statusPageErrors.notFound));

		const { result } = await callTool(key, "delete_status_page", { id: "another-teams-page" });

		expect(result?.isError).toBe(true);
		expect(result?.content?.[0]?.text).toBe("Status page not found");
	});

	it.each([
		["create_status_page", STATUS_PAGE_BODY],
		["edit_status_page", { id: "s1", ...STATUS_PAGE_BODY }],
		["delete_status_page", { id: "s1" }],
	])("writes a call to %s to the audit log", async (name, args) => {
		const key = await createKey(write);

		await callTool(key, name, args);

		expect(logger.info).toHaveBeenCalledWith(expect.objectContaining({ tool: name }), "MCP write tool called");
	});

	it("refuses to call a write tool with a key that has only the read scope", async () => {
		const key = await createKey(read);

		const response = await callTool(key, "delete_status_page", { id: "s1" });

		expect(isRejected(response)).toBe(true);
		expect(deleteStatusPage).not.toHaveBeenCalled();
	});
});

describe("MCP optional boolean filters", () => {
	const INCIDENT_LIST_ARGS = { sortOrder: "desc", page: 0, rowsPerPage: 25 };

	it("does not require the status filter on list_incidents", async () => {
		const key = await createKey(["incidents:read"]);

		const inputSchema = await inputSchemaOf(key, "list_incidents");

		expect(Object.keys(inputSchema?.properties ?? {})).toContain("status");
		expect(inputSchema?.required ?? []).not.toContain("status");
	});

	it.each([[true], ["true"]])("passes a status filter sent as %j to the service as a boolean", async (status) => {
		const key = await createKey(["incidents:read"]);

		const response = await callTool(key, "list_incidents", { ...INCIDENT_LIST_ARGS, status });

		expect(isRejected(response)).toBe(false);
		expect(getIncidentsByTeam.mock.calls[0]).toContain(true);
		expect(getIncidentsByTeam.mock.calls[0]).not.toContain("true");
	});

	it("rejects a status filter that is not true or false", async () => {
		const key = await createKey(["incidents:read"]);

		const response = await callTool(key, "list_incidents", { ...INCIDENT_LIST_ARGS, status: "open" });

		expect(isRejected(response)).toBe(true);
		expect(getIncidentsByTeam).not.toHaveBeenCalled();
	});
});

describe("MCP endpoint when the setting is off", () => {
	it("answers 404 to a request with a valid key, and lists no tools", async () => {
		const key = await createKey(["*:read", "*:write"]);
		getCachedDBSettings.mockResolvedValue({ mcpEnabled: false });

		const response = await post(key, "tools/list");

		expect(response.status).toBe(404);
		expect(await response.json()).toMatchObject({ msg: "The MCP server is turned off" });
	});

	it("answers 404, not 401, to a request with no key", async () => {
		getCachedDBSettings.mockResolvedValue({ mcpEnabled: false });

		const response = await post(undefined, "tools/list");

		expect(response.status).toBe(404);
	});

	it("does not call a tool", async () => {
		const key = await createKey(["*:read"]);
		getCachedDBSettings.mockResolvedValue({ mcpEnabled: false });

		const response = await post(key, "tools/call", { name: "list_monitors", arguments: {} });

		expect(response.status).toBe(404);
		expect(getMonitorsByTeamId).not.toHaveBeenCalled();
	});

	it("answers 404 to a GET as well", async () => {
		getCachedDBSettings.mockResolvedValue({ mcpEnabled: false });

		const response = await fetch(url);

		expect(response.status).toBe(404);
	});

	it("works on the next request once the setting is turned on, with no restart", async () => {
		const key = await createKey(["monitors:read"]);
		getCachedDBSettings.mockResolvedValue({ mcpEnabled: false });
		const whileOff = await post(key, "tools/list");

		getCachedDBSettings.mockResolvedValue({ mcpEnabled: true });
		const whileOn = await rpc(key, "tools/list");

		expect(whileOff.status).toBe(404);
		expect(whileOn.result?.tools?.map((tool) => tool.name)).toEqual(MONITOR_TOOLS);
	});

	it("stops working on the next request once the setting is turned off", async () => {
		const key = await createKey(["monitors:read"]);
		await rpc(key, "tools/list");

		getCachedDBSettings.mockResolvedValue({ mcpEnabled: false });
		const response = await post(key, "tools/list");

		expect(response.status).toBe(404);
	});
});

describe("MCP group tools", () => {
	it("marks the read tools read-only and only the delete tool destructive", async () => {
		const key = await createKey(["groups:read", "groups:write"]);

		const { result } = await rpc(key, "tools/list");

		const hints = Object.fromEntries((result?.tools ?? []).map((tool) => [tool.name, tool.annotations]));
		expect(hints).toEqual({
			create_group: { readOnlyHint: false, destructiveHint: false },
			list_groups: { readOnlyHint: true },
			get_group: { readOnlyHint: true },
			rename_group: { readOnlyHint: false, destructiveHint: false },
			delete_group: { readOnlyHint: false, destructiveHint: true },
		});
	});

	it("offers a user key the read tools and none that change a group", async () => {
		const key = await createKey(["groups:read", "groups:write"], undefined, "user");

		const { result } = await rpc(key, "tools/list");

		expect(result?.tools?.map((tool) => tool.name)).toEqual(GROUP_TOOLS);
	});

	it("lists the team's groups as JSON text", async () => {
		const key = await createKey(["groups:read"]);

		const response = await callTool(key, "list_groups");

		expect(response.result?.isError).toBe(false);
		expect(jsonOf(response)).toEqual(GROUPS);
		expect(getGroupsByTeamId).toHaveBeenCalledWith(teamId);
	});

	it("gets one group by id with a read-only key", async () => {
		const key = await createKey(["*:read"]);

		const response = await callTool(key, "get_group", { id: GROUP_ID });

		expect(jsonOf(response)).toEqual(GROUPS[0]);
		expect(getGroup).toHaveBeenCalledWith(GROUP_ID, teamId);
	});

	it("reports a group the team does not have", async () => {
		const key = await createKey(["groups:read"]);
		getGroup.mockRejectedValue(new AppError(groupErrors.notFound));

		const { result } = await callTool(key, "get_group", { id: GROUP_ID });

		expect(result?.isError).toBe(true);
		expect(result?.content?.[0]?.text).toBe("Group not found");
	});

	it("creates a group from its name for the key's team", async () => {
		const key = await createKey(["groups:write"]);

		const response = await callTool(key, "create_group", { name: "  Websites " });

		expect(response.result?.isError).toBe(false);
		expect(jsonOf(response)).toEqual(GROUPS[0]);
		expect(createGroup).toHaveBeenCalledWith(teamId, "Websites");
	});

	it("requires name to create a group", async () => {
		const key = await createKey(["groups:write"]);

		const inputSchema = await inputSchemaOf(key, "create_group");

		expect(inputSchema?.required).toEqual(["name"]);
	});

	it("reports a name the team already uses", async () => {
		const key = await createKey(["groups:write"]);
		createGroup.mockRejectedValue(new AppError(groupErrors.nameTaken));

		const { result } = await callTool(key, "create_group", { name: "Websites" });

		expect(result?.isError).toBe(true);
		expect(result?.content?.[0]?.text).toBe("A group with that name already exists");
	});

	it("renames a group for the key's team", async () => {
		const key = await createKey(["groups:write"]);

		const response = await callTool(key, "rename_group", { id: GROUP_ID, name: "Sites" });

		expect(response.result?.isError).toBe(false);
		expect(renameGroup).toHaveBeenCalledWith(GROUP_ID, teamId, "Sites");
	});

	it("requires id and name to rename a group", async () => {
		const key = await createKey(["groups:write"]);

		const inputSchema = await inputSchemaOf(key, "rename_group");

		expect([...(inputSchema?.required ?? [])].sort()).toEqual(["id", "name"]);
	});

	it("deletes a group for the key's team and returns the message", async () => {
		const key = await createKey(["groups:write"]);

		const response = await callTool(key, "delete_group", { id: GROUP_ID });

		expect(response.result?.isError).toBe(false);
		expect(response.result?.content?.[0]?.text).toBe("Group deleted successfully");
		expect(deleteGroup).toHaveBeenCalledWith(GROUP_ID, teamId);
	});

	it.each([
		["get_group", { id: "not-an-id" }, getGroup],
		["create_group", { name: "" }, createGroup],
		["create_group", { name: "x".repeat(51) }, createGroup],
		["rename_group", { id: GROUP_ID, name: "   " }, renameGroup],
		["delete_group", { id: "not-an-id" }, deleteGroup],
	])("rejects %s with %j without calling the service", async (name, args, serviceMethod) => {
		const key = await createKey(["groups:read", "groups:write"]);

		const response = await callTool(key, name, args);

		expect(isRejected(response)).toBe(true);
		expect(serviceMethod).not.toHaveBeenCalled();
	});

	it("refuses to call a write tool with a key that has only the read scope", async () => {
		const key = await createKey(["groups:read"]);

		const response = await callTool(key, "delete_group", { id: GROUP_ID });

		expect(isRejected(response)).toBe(true);
		expect(deleteGroup).not.toHaveBeenCalled();
	});
});

describe("MCP get_system_diagnostics", () => {
	const scopes = ["diagnostic:write"];

	it.each([["*:read"], ["diagnostic:read"], ["monitors:write"]])("is not offered to a key with only %s", async (scope) => {
		const key = await createKey([scope]);

		const { result } = await rpc(key, "tools/list");

		expect((result?.tools ?? []).map((tool) => tool.name)).not.toContain("get_system_diagnostics");
	});

	it("is offered to a Read and write key from Settings", async () => {
		const key = await createKey(["*:read", "*:write"]);

		const { result } = await rpc(key, "tools/list");

		expect(result?.tools?.map((tool) => tool.name)).toContain("get_system_diagnostics");
	});

	it("takes no input and is marked read-only", async () => {
		const key = await createKey(scopes);

		const { result } = await rpc(key, "tools/list");
		const [tool] = result?.tools ?? [];

		expect(tool?.name).toBe("get_system_diagnostics");
		expect(tool?.annotations).toEqual({ readOnlyHint: true });
		expect(tool?.inputSchema?.properties).toEqual({});
	});

	it("returns the server's diagnostics as JSON text", async () => {
		const key = await createKey(scopes);

		const response = await callTool(key, "get_system_diagnostics");

		expect(response.result?.isError).toBe(false);
		expect(jsonOf(response)).toEqual(DIAGNOSTICS);
		expect(getSystemStats).toHaveBeenCalledTimes(1);
	});

	it("does not write the call to the audit log, because it changes nothing", async () => {
		const key = await createKey(scopes);

		await callTool(key, "get_system_diagnostics");

		expect(logger.info).not.toHaveBeenCalledWith(expect.anything(), "MCP write tool called");
	});

	it("refuses a call from a read-only key", async () => {
		const key = await createKey(["*:read"]);

		const response = await callTool(key, "get_system_diagnostics");

		expect(isRejected(response)).toBe(true);
		expect(getSystemStats).not.toHaveBeenCalled();
	});

	it("hides the cause when the diagnostics cannot be read", async () => {
		const key = await createKey(scopes);
		getSystemStats.mockRejectedValue(new Error("connect ECONNREFUSED mongo:27017"));

		const { result } = await callTool(key, "get_system_diagnostics");

		expect(result?.isError).toBe(true);
		expect(result?.content?.[0]?.text).toBe("Internal server error");
	});
});

describe("MCP tools and the key's role", () => {
	it("offers a user key that holds every scope only the tools open to members", async () => {
		const key = await createKey(["*:read", "*:write"], undefined, "user");

		const { result } = await rpc(key, "tools/list");

		expect(result?.tools?.map((tool) => tool.name)).toEqual(TOOL_NAMES);
	});

	it("offers a user key no tool that changes anything", async () => {
		const key = await createKey(["*:read", "*:write"], undefined, "user");

		const { result } = await rpc(key, "tools/list");

		const changing = (result?.tools ?? []).filter((tool) => tool.annotations?.readOnlyHint !== true);
		expect(changing).toEqual([]);
	});

	it.each([
		["create_monitor", { name: "API", type: "http", url: "https://example.com" }],
		["delete_monitor", { monitorId: MONITOR_ID }],
		["delete_notification_channel", { id: "n1" }],
		["get_system_diagnostics", {}],
	])("rejects a user key's call to %s without reaching the service", async (name, args) => {
		const key = await createKey(["*:read", "*:write"], undefined, "user");

		const response = await callTool(key, name, args);

		expect(isRejected(response)).toBe(true);
		expect(createMonitor).not.toHaveBeenCalled();
		expect(deleteMonitor).not.toHaveBeenCalled();
		expect(deleteNotificationById).not.toHaveBeenCalled();
		expect(getSystemStats).not.toHaveBeenCalled();
	});

	it("offers a user key with only read scopes what a read-only key was offered before", async () => {
		const key = await createKey(["*:read"], undefined, "user");

		const { result } = await rpc(key, "tools/list");

		expect(result?.tools?.map((tool) => tool.name)).toEqual(TOOL_NAMES);
	});

	it("offers an admin key with only read scopes the admin-only read tool, and nothing that changes anything", async () => {
		const readOnlyAdmin = await createKey(["*:read"], undefined, "admin");
		const fullAdmin = await createKey(["*:read", "*:write"], undefined, "admin");

		const reads = await rpc(readOnlyAdmin, "tools/list");
		const all = await rpc(fullAdmin, "tools/list");

		expect(reads.result?.tools?.map((tool) => tool.name)).toEqual([...TOOL_NAMES, ...DIAGNOSTIC_TOOLS]);
		expect(changingTools(reads.result?.tools)).toEqual([]);
		expect(all.result?.tools?.map((tool) => tool.name)).toEqual(
			expect.arrayContaining(["create_monitor", "delete_monitor", "get_system_diagnostics"])
		);
	});

	it("still lets a user key call a tool open to members", async () => {
		const key = await createKey(["*:read"], undefined, "user");

		const response = await callTool(key, "get_monitor_statuses");

		expect(response.result?.isError).toBe(false);
	});
});

describe("MCP tools after write includes read", () => {
	it("offers a member key with every read scope the member tools and not the admin-only one", async () => {
		const key = await createKey(["*:read"], undefined, "user");

		const { result } = await rpc(key, "tools/list");

		expect(result?.tools?.map((tool) => tool.name)).toEqual(TOOL_NAMES);
		expect(result?.tools?.map((tool) => tool.name)).not.toContain("get_system_diagnostics");
	});

	it("lets an admin key with only the read scope read the server diagnostics", async () => {
		const key = await createKey(["diagnostic:read"], undefined, "admin");

		const response = await callTool(key, "get_system_diagnostics");

		expect(response.result?.isError).toBe(false);
		expect(jsonOf(response)).toEqual(DIAGNOSTICS);
	});

	it("offers a key with monitors:write the monitor read tools and nothing for another resource", async () => {
		const key = await createKey(["monitors:write"]);

		const { result } = await rpc(key, "tools/list");
		const names = (result?.tools ?? []).map((tool) => tool.name);

		expect(names).toEqual(expect.arrayContaining([...MONITOR_TOOLS, ...MONITOR_WRITE_TOOLS]));
		expect(names).not.toContain("list_incidents");
		expect(names).not.toContain("list_notification_channels");
	});

	it("lets a key with monitors:write alone list monitors", async () => {
		const key = await createKey(["monitors:write"]);

		const response = await callTool(key, "get_monitor_statuses");

		expect(response.result?.isError).toBe(false);
	});

	it("still refuses a read-only key a tool that changes something", async () => {
		const key = await createKey(["*:read"], undefined, "admin");

		const response = await callTool(key, "delete_monitor", { monitorId: MONITOR_ID });

		expect(isRejected(response)).toBe(true);
		expect(deleteMonitor).not.toHaveBeenCalled();
	});
});
