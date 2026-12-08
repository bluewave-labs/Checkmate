import type { Request, RequestHandler, Response } from "express";
import { z, type ZodObject } from "zod";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { toNodeHandler } from "@modelcontextprotocol/node";
import type { Handler } from "@/api/controllers/controllerUtils.js";
import { mcpAdapter } from "@/api/mcp/mcpAdapter.js";
import type { RouteDef, RouteTable } from "@/api/routes/defineRoutes.js";
import { requiredScope } from "@/api/routes/requiredScope.js";
import { scopeAllows, type ApiKeyScope } from "@/domain/api-keys/api-key.type.js";
import type { AuthenticatedUser } from "@/domain/users/user.type.js";
import { APP_VERSION } from "@/utils/appVersion.js";

const MCP_SERVER_INFO = { name: "checkmate", version: APP_VERSION };

export type McpTool = { name: string; description: string; inputSchema: ZodObject; scope: ApiKeyScope; handler: Handler };

const toInputSchema = <C>(route: RouteDef<C>, name: string): ZodObject => {
	const params = route.params?.shape ?? {};
	const query = route.query?.shape ?? {};
	const shared = Object.keys(params).filter((key) => key in query);
	if (shared.length > 0) throw new Error(`MCP tool ${name}: ${shared.join(", ")} is both a path param and a query field`);
	return z.object({ ...params, ...query });
};

export const collectMcpTools = <C>(table: RouteTable<C>, controller: C): McpTool[] => {
	const tools: McpTool[] = [];
	for (const route of table.routes) {
		if (!route.mcp) continue;
		const { name, description } = route.mcp;
		if (route.method !== "get") throw new Error(`MCP tool ${name}: only GET routes can be tools`);

		const scope = requiredScope(table, route);
		if (!scope) throw new Error(`MCP tool ${name}: the route has no scope`);

		tools.push({ name, description, inputSchema: toInputSchema(route, name), scope, handler: controller[route.handler] as Handler });
	}
	return tools;
};

export const createMcpRequestHandler = (tools: McpTool[]): RequestHandler => {
	const handler = createMcpHandler((ctx) => {
		const server = new McpServer(MCP_SERVER_INFO);
		const user = ctx.authInfo?.extra?.user as AuthenticatedUser | undefined;
		if (!user) return server;

		const scopes = ctx.authInfo?.scopes ?? [];
		for (const tool of tools) {
			if (!scopeAllows(scopes, tool.scope)) continue;
			server.registerTool(tool.name, { description: tool.description, inputSchema: tool.inputSchema, annotations: { readOnlyHint: true } }, (input) =>
				mcpAdapter(tool.handler, input, user)
			);
		}
		return server;
	});
	const node = toNodeHandler(handler);

	return (req: Request, res: Response) => node(req, res, req.body);
};
