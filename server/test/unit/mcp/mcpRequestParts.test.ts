import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import express from "express";
import type { AddressInfo } from "node:net";
import { z } from "zod";
import type { Handler } from "../../../src/api/controllers/controllerUtils.ts";
import { collectMcpTools, createMcpRequestHandler } from "../../../src/api/mcp/mcpHandler.ts";
import type { RouteTable } from "../../../src/api/routes/defineRoutes.ts";
import type { AuthenticatedUser } from "../../../src/domain/users/user.type.ts";
import { createMockLogger } from "../../helpers/createMockLogger.ts";

type Controller = { edit: Handler };

const user: AuthenticatedUser = { id: "user-1", teamId: "team-1", role: ["admin"] };

const edit: Handler = async (req, res) => {
	res.json({ success: true, msg: "ok", data: { params: req.params, query: req.query, body: req.body } });
};

const table: RouteTable<Controller> = {
	prefix: "/things",
	tag: "things",
	auth: "jwt",
	apiKey: true,
	routes: [
		{
			method: "patch",
			path: "/:thingId",
			handler: "edit",
			summary: "Edit a thing",
			params: z.object({ thingId: z.string() }),
			query: z.object({ notify: z.boolean().optional() }),
			body: z.object({ name: z.string().optional(), size: z.number().default(3) }),
			mcp: { name: "edit_thing", description: "Edit a thing" },
		},
	],
};

let url: string;
let close: () => Promise<void>;

beforeAll(async () => {
	const app = express();
	app.use(express.json());
	app.post(
		"/mcp",
		(req, _res, next) => {
			req.auth = { token: "key", clientId: "key-1", scopes: ["things:write"], extra: { user } };
			next();
		},
		createMcpRequestHandler(collectMcpTools(table, { edit }), createMockLogger() as never)
	);
	const server = app.listen(0);
	await new Promise((resolve) => server.once("listening", resolve));
	url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
	close = () => new Promise((resolve) => server.close(() => resolve()));
});

afterAll(async () => {
	await close();
});

const callTool = async (args: Record<string, unknown>) => {
	const response = await fetch(url, {
		method: "POST",
		headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
		body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "edit_thing", arguments: args } }),
	});
	const text = await response.text();
	const json = response.headers.get("content-type")?.includes("text/event-stream")
		? (text.split("\n").find((line) => line.startsWith("data: ")) ?? "").slice("data: ".length)
		: text;
	const { result } = JSON.parse(json) as { result?: { content?: { text: string }[] } };
	return JSON.parse(result?.content?.[0]?.text ?? "null") as Record<string, unknown>;
};

describe("MCP request parts", () => {
	it("gives each part of the request only its own fields", async () => {
		const parts = await callTool({ thingId: "t1", notify: true, name: "Thing", size: 5 });

		expect(parts).toEqual({ params: { thingId: "t1" }, query: { notify: true }, body: { name: "Thing", size: 5 } });
	});

	it("leaves out the fields the caller did not send", async () => {
		const parts = await callTool({ thingId: "t1" });

		expect(parts.params).toEqual({ thingId: "t1" });
		expect(parts.query).toEqual({});
		expect(parts.body).not.toHaveProperty("name");
	});
});
