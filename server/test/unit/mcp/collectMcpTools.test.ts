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

	it.each(["post", "put", "patch", "delete"] as const)("refuses a tagged %s route", (method) => {
		const table = setup([tagged({ method })]);

		expect(() => collectMcpTools(table, { list })).toThrow("MCP tool list_things: only GET routes can be tools");
	});

	it("refuses a route whose path param and query field share a name", () => {
		const table = setup([tagged({ params: z.object({ thingId: z.string() }), query: z.object({ thingId: z.string() }) })]);

		expect(() => collectMcpTools(table, { list })).toThrow("MCP tool list_things: thingId is both a path param and a query field");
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

	it("uses the role-restricted route's write scope", () => {
		const table = setup([tagged({ roles: ["admin"] })]);

		const [tool] = collectMcpTools(table, { list });

		expect(tool?.scope).toBe("things:write");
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
			"list_incidents: get /incidents/team (incidents:read)",
			"get_incident: get /incidents/:incidentId (incidents:read)",
			"list_maintenance_windows: get /maintenance-window/team (maintenance-window:read)",
			"list_monitors: get /monitors/team (monitors:read)",
			"get_monitor_statuses: get /monitors/team/status (monitors:read)",
			"get_uptime_details: get /monitors/uptime/details/:monitorId (monitors:read)",
			"get_monitor: get /monitors/:monitorId (monitors:read)",
		]);
	});

	it("gives every tool a unique name", async () => {
		const tables = await loadTables();

		const names = tables.flatMap((table) => collectMcpTools(table, stubController).map((tool) => tool.name));

		expect(new Set(names).size).toBe(names.length);
	});
});
