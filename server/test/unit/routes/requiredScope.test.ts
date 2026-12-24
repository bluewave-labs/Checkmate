import { describe, expect, it } from "@jest/globals";
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { RouteTable } from "../../../src/api/routes/defineRoutes.ts";
import { requiredScope } from "../../../src/api/routes/requiredScope.ts";

type Table = RouteTable<Record<string, unknown>>;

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

const setup = (): Table => ({ prefix: "/things", tag: "things", auth: "jwt", routes: [] });

describe("requiredScope", () => {
	it("requires read for a GET any member can call", () => {
		const table = setup();

		expect(requiredScope(table, { method: "get", path: "/", handler: "list", summary: "List" })).toBe("things:read");
	});

	it.each(["post", "put", "patch", "delete"] as const)("requires write for a %s", (method) => {
		const table = setup();

		expect(requiredScope(table, { method, path: "/", handler: "change", summary: "Change" })).toBe("things:write");
	});

	it("requires read for a GET gated to a role, leaving the role to the role check", () => {
		const table = setup();

		expect(requiredScope(table, { method: "get", path: "/export", handler: "export", summary: "Export", roles: ["admin", "superadmin"] })).toBe(
			"things:read"
		);
	});

	it.each(["post", "put", "patch", "delete"] as const)("requires write for a %s whether or not it is gated to a role", (method) => {
		const table = setup();

		expect(requiredScope(table, { method, path: "/", handler: "change", summary: "Change", roles: ["admin", "superadmin"] })).toBe("things:write");
		expect(requiredScope(table, { method, path: "/", handler: "change", summary: "Change" })).toBe("things:write");
	});

	it("uses the route's own scope when it declares one", () => {
		const table = setup();

		expect(requiredScope(table, { method: "post", path: "/search", handler: "search", summary: "Search", scope: "things:read" })).toBe("things:read");
		expect(requiredScope(table, { method: "get", path: "/rotate", handler: "rotate", summary: "Rotate", scope: "things:write" })).toBe(
			"things:write"
		);
	});

	it("requires no scope when the route declares none", () => {
		const table = setup();

		expect(requiredScope(table, { method: "get", path: "/current", handler: "current", summary: "Current", scope: null })).toBeNull();
	});

	it("names the resource after the table's tag", () => {
		const table: Table = { ...setup(), tag: "maintenance-window" };

		expect(requiredScope(table, { method: "get", path: "/", handler: "list", summary: "List" })).toBe("maintenance-window:read");
	});
});

describe("route tables", () => {
	it("ask a key for read on the notification GET routes and write on the rest", async () => {
		const tables = await loadTables();
		const table = tables.find((candidate) => candidate.tag === "notifications");
		if (!table) throw new Error("No notifications table");

		const scopes = table.routes.map((route) => `${route.method} ${route.path}: ${requiredScope(table, route)}`);

		expect(scopes.sort()).toEqual([
			"delete /:id: notifications:write",
			"get /:id: notifications:read",
			"get /team: notifications:read",
			"patch /:id: notifications:write",
			"post /: notifications:write",
			"post /test/all: notifications:write",
			"post /test: notifications:write",
		]);
	});

	it("close no notification route to API keys", async () => {
		const tables = await loadTables();
		const table = tables.find((candidate) => candidate.tag === "notifications");

		expect(table?.apiKey).toBe(true);
		expect(table?.routes.filter((route) => route.apiKey === false)).toEqual([]);
	});

	it("open exactly these resources to API keys", async () => {
		const tables = await loadTables();

		const reachable = tables.filter((table) => table.apiKey).map((table) => table.tag);

		expect(reachable.sort()).toEqual([
			"checks",
			"diagnostic",
			"geo-checks",
			"groups",
			"incidents",
			"maintenance-window",
			"monitors",
			"notifications",
			"status-page",
			"tags",
		]);
	});

	it("open exactly one route to API keys outside those tables", async () => {
		const tables = await loadTables();

		const opened = tables.flatMap((table) =>
			table.routes.filter((route) => route.apiKey === true).map((route) => `${route.method} ${table.prefix}${route.path}`)
		);

		expect(opened).toEqual(["get /api-keys/current"]);
	});

	it("close exactly these routes to API keys inside those tables", async () => {
		const tables = await loadTables();

		const closed = tables.flatMap((table) =>
			table.routes.filter((route) => route.apiKey === false).map((route) => `${route.method} ${table.prefix}${route.path}`)
		);

		expect(closed).toEqual(["get /incidents/team/unseen-count", "get /incidents/team/unseen"]);
	});

	it("only open tables that sit behind the session middleware", async () => {
		const tables = await loadTables();

		const reachable = tables.filter((table) => table.apiKey);

		expect(reachable.filter((table) => table.auth !== "jwt")).toEqual([]);
	});

	it("require write for no read in the reachable tables", async () => {
		const tables = await loadTables();

		const gatedReads = tables
			.filter((table) => table.apiKey)
			.flatMap((table) =>
				table.routes
					.filter((route) => route.method === "get" && requiredScope(table, route)?.endsWith(":write"))
					.map((route) => `${table.prefix}${route.path}`)
			);

		expect(gatedReads).toEqual([]);
	});

	it("keep exactly these reads in the reachable tables for admins", async () => {
		const tables = await loadTables();

		const adminReads = tables
			.filter((table) => table.apiKey)
			.flatMap((table) =>
				table.routes
					.filter((route) => route.method === "get" && (route.auth ?? table.auth) === "jwt" && route.roles && !route.roles.includes("user"))
					.map((route) => `${table.prefix}${route.path}`)
			);

		expect(adminReads.sort()).toEqual([
			"/diagnostic/system",
			"/monitors/docker/details/:monitorId/containers/:containerName/logs",
			"/monitors/export/json",
		]);
	});

	it("gate every write in the reachable tables to a role", async () => {
		const tables = await loadTables();

		const openWrites = tables
			.filter((table) => table.apiKey)
			.flatMap((table) =>
				table.routes
					.filter((route) => (route.auth ?? table.auth) === "jwt" && route.method !== "get" && !route.roles)
					.map((route) => `${route.method} ${table.prefix}${route.path}`)
			);

		expect(openWrites).toEqual([]);
	});
});
