import { describe, expect, it } from "@jest/globals";
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { collectMcpTools } from "../../../src/api/mcp/mcpHandler.ts";
import type { RouteDef, RouteTable } from "../../../src/api/routes/defineRoutes.ts";

type Controller = Record<string, unknown>;
type Table = RouteTable<Controller>;
type Route = RouteDef<Controller>;

const routesDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../src/api/routes");

const loadTables = async (): Promise<Table[]> => {
	const files = readdirSync(routesDir)
		.filter((file) => file !== "defineRoutes.ts" && file.endsWith("Routes.ts"))
		.sort();
	return Promise.all(
		files.map(async (file) => {
			const module = (await import(`../../../src/api/routes/${file}`)) as Record<string, Table>;
			const table = Object.values(module)[0];
			if (!table) throw new Error(`${file} exports no route table`);
			return table;
		})
	);
};

const list = () => undefined;
const stubController = new Proxy({}, { get: () => list }) as Controller;

const setup = (routes: Route[]): Table => ({ prefix: "/things", tag: "things", auth: "jwt", apiKey: true, routes });

const tagged = (overrides: Partial<Route> = {}): Route => ({
	method: "get",
	path: "/",
	handler: "list",
	summary: "List things",
	mcp: { name: "list_things", description: "List the things" },
	...overrides,
});

describe("collectMcpTools", () => {
	it("turns a tagged GET route into a tool", () => {
		const table = setup([tagged()]);

		const tools = collectMcpTools(table, { list });

		expect(tools).toHaveLength(1);
		expect(tools[0]).toMatchObject({ name: "list_things", description: "List the things", scope: "things:read", handler: list });
	});

	it("skips a route with no mcp field", () => {
		const table = setup([{ method: "get", path: "/", handler: "list", summary: "List things" }]);

		expect(collectMcpTools(table, { list })).toEqual([]);
	});

	it("merges the route's path params and query fields into one input schema", () => {
		const table = setup([
			tagged({ path: "/:thingId", params: z.object({ thingId: z.string() }), query: z.object({ limit: z.number().optional() }) }),
		]);

		const [tool] = collectMcpTools(table, { list });

		expect(Object.keys(tool?.inputSchema.shape ?? {})).toEqual(["thingId", "limit"]);
	});

	it("gives a route with no params and no query an empty input schema", () => {
		const table = setup([tagged()]);

		const [tool] = collectMcpTools(table, { list });

		expect(Object.keys(tool?.inputSchema.shape ?? {})).toEqual([]);
	});

	it.each(["post", "put", "patch", "delete"] as const)("turns a tagged %s route into a tool with the write scope", (method) => {
		const table = setup([tagged({ method })]);

		const [tool] = collectMcpTools(table, { list });

		expect(tool).toMatchObject({ name: "list_things", scope: "things:write", handler: list });
	});

	it("marks a GET route read-only", () => {
		const [tool] = collectMcpTools(setup([tagged()]), { list });

		expect(tool?.annotations).toEqual({ readOnlyHint: true });
	});

	it.each(["post", "put", "patch"] as const)("marks a %s route as neither read-only nor destructive", (method) => {
		const [tool] = collectMcpTools(setup([tagged({ method })]), { list });

		expect(tool?.annotations).toEqual({ readOnlyHint: false, destructiveHint: false });
	});

	it("marks a DELETE route destructive", () => {
		const [tool] = collectMcpTools(setup([tagged({ method: "delete" })]), { list });

		expect(tool?.annotations).toEqual({ readOnlyHint: false, destructiveHint: true });
	});

	it("merges the route's body fields into the input schema and records which part each field belongs to", () => {
		const table = setup([
			tagged({
				method: "patch",
				path: "/:thingId",
				params: z.object({ thingId: z.string() }),
				query: z.object({ notify: z.boolean().optional() }),
				body: z.object({ name: z.string(), size: z.number().optional() }),
			}),
		]);

		const [tool] = collectMcpTools(table, { list });

		expect(Object.keys(tool?.inputSchema.shape ?? {})).toEqual(["thingId", "notify", "name", "size"]);
		expect(tool?.fields).toEqual({ params: ["thingId"], query: ["notify"], body: ["name", "size"] });
	});

	it("reads the fields of a strict, refined body", () => {
		const body = z
			.object({ name: z.string() })
			.strict()
			.superRefine(() => undefined);

		const [tool] = collectMcpTools(setup([tagged({ method: "post", body })]), { list });

		expect(tool?.fields.body).toEqual(["name"]);
	});

	it("refuses a body that is not an object", () => {
		const table = setup([tagged({ method: "post", body: z.array(z.string()) })]);

		expect(() => collectMcpTools(table, { list })).toThrow("MCP tool list_things: the body must be an object");
	});

	it.each([
		["a path param and a query field", { params: z.object({ thingId: z.string() }), query: z.object({ thingId: z.string() }) }],
		["a path param and a body field", { params: z.object({ thingId: z.string() }), body: z.object({ thingId: z.string() }) }],
		["a query field and a body field", { query: z.object({ thingId: z.string() }), body: z.object({ thingId: z.string() }) }],
	])("refuses a route where %s share a name", (_label, schemas) => {
		const table = setup([tagged({ method: "post", ...schemas })]);

		expect(() => collectMcpTools(table, { list })).toThrow("MCP tool list_things: thingId is used by more than one of path params, query and body");
	});

	it("refuses a route no API key role may call", () => {
		const table = setup([tagged({ method: "delete", roles: ["superadmin"] })]);

		expect(() => collectMcpTools(table, { list })).toThrow("MCP tool list_things: the route is not open to any API key role");
	});

	it.each([[["admin", "superadmin"]], [["user"]], [["superadmin", "user"]]] as const)("accepts a route open to %j", (roles) => {
		const table = setup([tagged({ method: "delete", roles: [...roles] })]);

		expect(collectMcpTools(table, { list })).toHaveLength(1);
	});

	it("gives a tool its route's roles, and none when the route has none", () => {
		const table = setup([tagged({ roles: ["admin", "superadmin"] }), tagged({ mcp: { name: "open_thing", description: "Open" } })]);

		const [gated, open] = collectMcpTools(table, { list });

		expect(gated?.roles).toEqual(["admin", "superadmin"]);
		expect(open?.roles).toBeUndefined();
	});

	it("accepts a route the API key role may call", () => {
		const table = setup([tagged({ method: "delete", roles: ["admin", "superadmin"] })]);

		expect(collectMcpTools(table, { list })).toHaveLength(1);
	});

	it("collects an upload route, with its body fields and no file field", () => {
		const table = setup([tagged({ method: "post", upload: "logo", body: z.object({ name: z.string(), removeLogo: z.string().optional() }) })]);

		const [tool] = collectMcpTools(table, { list });

		expect(tool?.fields.body).toEqual(["name", "removeLogo"]);
		expect(Object.keys(tool?.inputSchema.shape ?? {})).toEqual(["name", "removeLogo"]);
	});

	it("collects an upload route that has no body", () => {
		const table = setup([tagged({ method: "post", upload: "logo" })]);

		const [tool] = collectMcpTools(table, { list });

		expect(tool?.fields.body).toEqual([]);
	});

	it("refuses a route that is closed to API keys", () => {
		const table = setup([tagged({ apiKey: false })]);

		expect(() => collectMcpTools(table, { list })).toThrow("MCP tool list_things: the route does not accept API keys");
	});

	it("refuses a route in a table that is closed to API keys", () => {
		const table: Table = { ...setup([tagged()]), apiKey: false };

		expect(() => collectMcpTools(table, { list })).toThrow("MCP tool list_things: the route does not accept API keys");
	});

	it("accepts a route that opens itself to API keys in a closed table", () => {
		const table: Table = { ...setup([tagged({ apiKey: true })]), apiKey: undefined };

		expect(collectMcpTools(table, { list })).toHaveLength(1);
	});

	it("refuses a route with no scope", () => {
		const table = setup([tagged({ scope: null })]);

		expect(() => collectMcpTools(table, { list })).toThrow("MCP tool list_things: the route has no scope");
	});

	it("gives a role-restricted GET the read scope and keeps its roles", () => {
		const table = setup([tagged({ roles: ["admin"] })]);

		const [tool] = collectMcpTools(table, { list });

		expect(tool?.scope).toBe("things:read");
		expect(tool?.roles).toEqual(["admin"]);
	});

	it("exposes exactly these routes as tools", async () => {
		const tables = await loadTables();

		const exposed = tables.flatMap((table) =>
			collectMcpTools(table, stubController).map((tool) => {
				const route = table.routes.find((candidate) => candidate.mcp?.name === tool.name);
				return `${tool.name}: ${route?.method} ${table.prefix}${route?.path} (${tool.scope})`;
			})
		);

		expect(exposed).toEqual([
			"list_checks: get /checks/:monitorId (checks:read)",
			"get_system_diagnostics: get /diagnostic/system (diagnostic:read)",
			"create_group: post /groups/ (groups:write)",
			"list_groups: get /groups/team (groups:read)",
			"get_group: get /groups/:id (groups:read)",
			"rename_group: patch /groups/:id (groups:write)",
			"delete_group: delete /groups/:id (groups:write)",
			"list_incidents: get /incidents/team (incidents:read)",
			"get_incident: get /incidents/:incidentId (incidents:read)",
			"resolve_incident: put /incidents/:incidentId/resolve (incidents:write)",
			"create_maintenance_window: post /maintenance-window/ (maintenance-window:write)",
			"list_maintenance_windows: get /maintenance-window/team (maintenance-window:read)",
			"edit_maintenance_window: patch /maintenance-window/:id (maintenance-window:write)",
			"delete_maintenance_window: delete /maintenance-window/:id (maintenance-window:write)",
			"list_monitors: get /monitors/team (monitors:read)",
			"get_monitor_statuses: get /monitors/team/status (monitors:read)",
			"get_uptime_details: get /monitors/uptime/details/:monitorId (monitors:read)",
			"pause_monitors: post /monitors/bulk/pause (monitors:write)",
			"update_monitor_notifications: patch /monitors/notifications (monitors:write)",
			"create_monitor: post /monitors/ (monitors:write)",
			"get_monitor: get /monitors/:monitorId (monitors:read)",
			"edit_monitor: patch /monitors/:monitorId (monitors:write)",
			"delete_monitor: delete /monitors/:monitorId (monitors:write)",
			"create_notification_channel: post /notifications/ (notifications:write)",
			"test_monitor_notifications: post /notifications/test/all (notifications:write)",
			"test_notification_channel: post /notifications/test (notifications:write)",
			"list_notification_channels: get /notifications/team (notifications:read)",
			"get_notification_channel: get /notifications/:id (notifications:read)",
			"delete_notification_channel: delete /notifications/:id (notifications:write)",
			"edit_notification_channel: patch /notifications/:id (notifications:write)",
			"list_status_pages: get /status-page/team (status-page:read)",
			"create_status_page: post /status-page/ (status-page:write)",
			"edit_status_page: put /status-page/:id (status-page:write)",
			"delete_status_page: delete /status-page/:id (status-page:write)",
			"create_tag: post /tags/ (tags:write)",
			"list_tags: get /tags/team (tags:read)",
			"get_tag: get /tags/:id (tags:read)",
			"edit_tag: patch /tags/:id (tags:write)",
			"delete_tag: delete /tags/:id (tags:write)",
		]);
	});

	it("gives every tool a unique name", async () => {
		const tables = await loadTables();

		const names = tables.flatMap((table) => collectMcpTools(table, stubController).map((tool) => tool.name));

		expect(new Set(names).size).toBe(names.length);
	});
});
