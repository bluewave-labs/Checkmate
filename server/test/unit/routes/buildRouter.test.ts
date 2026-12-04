import { describe, expect, it, jest } from "@jest/globals";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { acceptsApiKey, buildRouter, type AuthMiddlewareLookup } from "../../../src/api/routes/buildRouter.ts";
import type { RouteTable } from "../../../src/api/routes/defineRoutes.ts";
import { AppError } from "../../../src/utils/AppError.ts";

type RouteLayer = { route: { path: string; methods: Record<string, boolean>; stack: { handle: RequestHandler }[] } };

const setup = () => {
	const jwt: RequestHandler = function jwt(_req, _res, next) {
		next();
	};
	const statusPage: RequestHandler = function statusPage(_req, _res, next) {
		next();
	};
	const apiKeyVerify: RequestHandler = function apiKeyVerify(_req, _res, next) {
		next();
	};
	const apiKey = jest.fn((_scope: string) => [apiKeyVerify]);
	const middleware: AuthMiddlewareLookup = { jwt, statusPage, apiKey };
	const controller = {
		list: function list(_req: Request, res: Response) {
			res.json({ success: true, msg: "ok" });
		},
		create: function create(_req: Request, res: Response) {
			res.json({ success: true, msg: "ok" });
		},
		resolve: function resolve(_req: Request, res: Response) {
			res.json({ success: true, msg: "ok" });
		},
		read: function read(_req: Request, res: Response) {
			res.json({ success: true, msg: "ok" });
		},
	};
	return { middleware, controller, apiKey, apiKeyVerify };
};

const layersOf = (router: ReturnType<typeof buildRouter>): RouteLayer[] => (router as unknown as { stack: RouteLayer[] }).stack;

describe("buildRouter", () => {
	it("registers one route per entry with the entry's method and path", () => {
		const { middleware, controller } = setup();
		const table: RouteTable<typeof controller> = {
			prefix: "/things",
			tag: "things",
			auth: "jwt",
			routes: [
				{ method: "get", path: "/", handler: "list", summary: "List" },
				{ method: "post", path: "/", handler: "create", summary: "Create" },
				{ method: "get", path: "/:id", handler: "read", summary: "Read" },
			],
		};

		const layers = layersOf(buildRouter(table, controller, middleware));

		expect(layers.map((l) => [Object.keys(l.route.methods)[0], l.route.path])).toEqual([
			["get", "/"],
			["post", "/"],
			["get", "/:id"],
		]);
	});

	it("installs guards in the order auth, roles, upload, then the controller method", () => {
		const { middleware, controller } = setup();
		const table: RouteTable<typeof controller> = {
			prefix: "/things",
			tag: "things",
			auth: "jwt",
			routes: [{ method: "post", path: "/", handler: "create", summary: "Create", roles: ["admin"], upload: "logo" }],
		};

		const [layer] = layersOf(buildRouter(table, controller, middleware));
		const handles = layer.route.stack.map((s) => s.handle);

		expect(handles).toHaveLength(4);
		expect(handles[0]).toBe(middleware.jwt);
		expect(handles[2].name).toBe("multerMiddleware");
		expect(handles[3]).toBe(controller.create);

		const next = jest.fn() as unknown as NextFunction;
		handles[1]({ user: { role: ["user"] } } as unknown as Request, {} as Response, next);
		const error = (next as jest.Mock).mock.calls[0][0] as AppError;
		expect(error).toBeInstanceOf(AppError);
		expect(error.status).toBe(403);
	});

	it("produces a layer with only the handler when the entry has no guards", () => {
		const { middleware, controller } = setup();
		const table: RouteTable<typeof controller> = {
			prefix: "/things",
			tag: "things",
			auth: "none",
			routes: [{ method: "get", path: "/", handler: "list", summary: "List" }],
		};

		const [layer] = layersOf(buildRouter(table, controller, middleware));

		expect(layer.route.stack.map((s) => s.handle)).toEqual([controller.list]);
	});

	it("uses the table auth by default and the entry auth where it overrides", () => {
		const { middleware, controller } = setup();
		const table: RouteTable<typeof controller> = {
			prefix: "/things",
			tag: "things",
			auth: "jwt",
			routes: [
				{ method: "get", path: "/", handler: "list", summary: "List" },
				{ method: "get", path: "/resolve", handler: "resolve", summary: "Resolve", auth: "none" },
				{ method: "get", path: "/:id", handler: "read", summary: "Read", auth: "statusPage" },
			],
		};

		const layers = layersOf(buildRouter(table, controller, middleware));

		expect(layers[0].route.stack.map((s) => s.handle)).toEqual([middleware.jwt, controller.list]);
		expect(layers[1].route.stack.map((s) => s.handle)).toEqual([controller.resolve]);
		expect(layers[2].route.stack.map((s) => s.handle)).toEqual([middleware.statusPage, controller.read]);
	});

	it("never asks for API key handlers when the table is not open to keys", () => {
		const { middleware, controller, apiKey } = setup();
		const table: RouteTable<typeof controller> = {
			prefix: "/things",
			tag: "things",
			auth: "jwt",
			routes: [
				{ method: "get", path: "/", handler: "list", summary: "List" },
				{ method: "post", path: "/", handler: "create", summary: "Create" },
			],
		};

		const layers = layersOf(buildRouter(table, controller, middleware));

		expect(apiKey).not.toHaveBeenCalled();
		expect(layers[0].route.stack.map((s) => s.handle)).toEqual([middleware.jwt, controller.list]);
	});

	it("installs the API key handlers with each route's scope when the table is open to keys", () => {
		const { middleware, controller, apiKey, apiKeyVerify } = setup();
		const table: RouteTable<typeof controller> = {
			prefix: "/things",
			tag: "things",
			auth: "jwt",
			apiKey: true,
			routes: [
				{ method: "get", path: "/", handler: "list", summary: "List" },
				{ method: "post", path: "/", handler: "create", summary: "Create", roles: ["admin"] },
			],
		};

		const layers = layersOf(buildRouter(table, controller, middleware));

		expect(apiKey.mock.calls.map(([scope]) => scope)).toEqual(["things:read", "things:write"]);
		expect(layers[0].route.stack.map((s) => s.handle)).toEqual([apiKeyVerify, controller.list]);
		expect(layers[1].route.stack[0].handle).toBe(apiKeyVerify);
		expect(layers[1].route.stack).toHaveLength(3);
	});

	it("lets a route opt in or out against its table", () => {
		const { middleware, controller, apiKeyVerify } = setup();
		const closed: RouteTable<typeof controller> = {
			prefix: "/closed",
			tag: "closed",
			auth: "jwt",
			routes: [
				{ method: "get", path: "/", handler: "list", summary: "List" },
				{ method: "get", path: "/current", handler: "read", summary: "Read", apiKey: true },
			],
		};
		const open: RouteTable<typeof controller> = {
			prefix: "/open",
			tag: "open",
			auth: "jwt",
			apiKey: true,
			routes: [
				{ method: "get", path: "/", handler: "list", summary: "List" },
				{ method: "get", path: "/private", handler: "read", summary: "Read", apiKey: false },
			],
		};

		const closedLayers = layersOf(buildRouter(closed, controller, middleware));
		const openLayers = layersOf(buildRouter(open, controller, middleware));

		expect(closedLayers[0].route.stack[0].handle).toBe(middleware.jwt);
		expect(closedLayers[1].route.stack[0].handle).toBe(apiKeyVerify);
		expect(openLayers[0].route.stack[0].handle).toBe(apiKeyVerify);
		expect(openLayers[1].route.stack[0].handle).toBe(middleware.jwt);
	});

	it("keeps public and status page routes off the API key handlers in a table open to keys", () => {
		const { middleware, controller, apiKey } = setup();
		const table: RouteTable<typeof controller> = {
			prefix: "/things",
			tag: "things",
			auth: "jwt",
			apiKey: true,
			routes: [
				{ method: "get", path: "/resolve", handler: "resolve", summary: "Resolve", auth: "none" },
				{ method: "get", path: "/:id", handler: "read", summary: "Read", auth: "statusPage" },
			],
		};

		const layers = layersOf(buildRouter(table, controller, middleware));

		expect(apiKey).not.toHaveBeenCalled();
		expect(layers[0].route.stack.map((s) => s.handle)).toEqual([controller.resolve]);
		expect(layers[1].route.stack.map((s) => s.handle)).toEqual([middleware.statusPage, controller.read]);
	});
});

describe("acceptsApiKey", () => {
	const route = { method: "get", path: "/", handler: "list", summary: "List" } as const;
	const closed: RouteTable<{ list: unknown }> = { prefix: "/things", tag: "things", auth: "jwt", routes: [] };
	const open: RouteTable<{ list: unknown }> = { ...closed, apiKey: true };

	it("follows the table, and lets the route override it either way", () => {
		expect(acceptsApiKey(closed, route)).toBe(false);
		expect(acceptsApiKey(open, route)).toBe(true);
		expect(acceptsApiKey(closed, { ...route, apiKey: true })).toBe(true);
		expect(acceptsApiKey(open, { ...route, apiKey: false })).toBe(false);
	});

	it.each(["none", "statusPage"] as const)("is false for a route with %s auth, even in a table open to keys", (auth) => {
		expect(acceptsApiKey(open, { ...route, auth })).toBe(false);
	});
});
