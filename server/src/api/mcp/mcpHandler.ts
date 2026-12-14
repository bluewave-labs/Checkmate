import type { Request, RequestHandler, Response } from "express";
import { z, ZodObject } from "zod";
import { createMcpHandler, McpServer, type ToolAnnotations } from "@modelcontextprotocol/server";
import { toNodeHandler } from "@modelcontextprotocol/node";
import type { Handler } from "@/api/controllers/controllerUtils.js";
import { mcpAdapter, type McpRequestParts } from "@/api/mcp/mcpAdapter.js";
import type { Method, RouteDef, RouteTable } from "@/api/routes/defineRoutes.js";
import { requiredScope } from "@/api/routes/requiredScope.js";
import { ApiKeyRoles, scopeAllows, type ApiKeyScope } from "@/domain/api-keys/api-key.type.js";
import type { AuthenticatedUser, UserRole } from "@/domain/users/user.type.js";
import { APP_VERSION } from "@/utils/appVersion.js";
import type { ILogger } from "@/utils/logger/logger.js";
import { acceptsApiKey } from "@/api/routes/buildRouter.js";

const SERVICE_NAME = "mcpHandler";
const MCP_SERVER_INFO = { name: "checkmate", version: APP_VERSION };

type McpToolFields = { params: string[]; query: string[]; body: string[] };

export type McpTool = {
	name: string;
	description: string;
	inputSchema: ZodObject;
	fields: McpToolFields;
	annotations: ToolAnnotations;
	scope: ApiKeyScope;
	roles?: UserRole[];
	handler: Handler;
};

const toBodyShape = <C>(route: RouteDef<C>, name: string) => {
	if (!route.body) return {};
	if (!(route.body instanceof ZodObject)) throw new Error(`MCP tool ${name}: the body must be an object`);
	return route.body.shape;
};

const toInput = <C>(route: RouteDef<C>, name: string): { inputSchema: ZodObject; fields: McpToolFields } => {
	const params = route.params?.shape ?? {};
	const query = route.query?.shape ?? {};
	const body = toBodyShape(route, name);
	const fields = { params: Object.keys(params), query: Object.keys(query), body: Object.keys(body) };

	const names = [...fields.params, ...fields.query, ...fields.body];
	const shared = names.filter((field, index) => names.indexOf(field) !== index);
	if (shared.length > 0) throw new Error(`MCP tool ${name}: ${shared.join(", ")} is used by more than one of path params, query and body`);

	return { inputSchema: z.object({ ...params, ...query, ...body }), fields };
};

const toAnnotations = (method: Method): ToolAnnotations => {
	if (method === "get") return { readOnlyHint: true };
	if (method === "delete") return { readOnlyHint: false, destructiveHint: true };
	return { readOnlyHint: false, destructiveHint: false };
};

export const collectMcpTools = <C>(table: RouteTable<C>, controller: C): McpTool[] => {
	const tools: McpTool[] = [];
	for (const route of table.routes) {
		if (!route.mcp) continue;
		const { name, description } = route.mcp;
		if (!acceptsApiKey(table, route)) throw new Error(`MCP tool ${name}: the route does not accept API keys`);
		if (route.roles && !ApiKeyRoles.some((role) => route.roles?.includes(role))) {
			throw new Error(`MCP tool ${name}: the route is not open to any API key role`);
		}
		const scope = requiredScope(table, route);
		if (!scope) throw new Error(`MCP tool ${name}: the route has no scope`);

		tools.push({
			name,
			description,
			...toInput(route, name),
			annotations: toAnnotations(route.method),
			scope,
			roles: route.roles,
			handler: controller[route.handler] as Handler,
		});
	}
	return tools;
};

const pick = (input: Record<string, unknown>, fields: string[]): Record<string, unknown> =>
	Object.fromEntries(fields.filter((field) => field in input).map((field) => [field, input[field]]));

const toRequestParts = (tool: McpTool, input: Record<string, unknown>): McpRequestParts => ({
	params: pick(input, tool.fields.params),
	query: pick(input, tool.fields.query),
	body: pick(input, tool.fields.body),
});

const roleAllows = (granted: readonly UserRole[], allowed: readonly UserRole[] | undefined): boolean => {
	if (!allowed) return true;
	return granted.some((role) => allowed.includes(role));
};

export const createMcpRequestHandler = (tools: McpTool[], logger: ILogger): RequestHandler => {
	const log = logger.child({ service: SERVICE_NAME });
	const handler = createMcpHandler((ctx) => {
		const server = new McpServer(MCP_SERVER_INFO);
		const user = ctx.authInfo?.extra?.user as AuthenticatedUser | undefined;
		if (!user) return server;

		const scopes = ctx.authInfo?.scopes ?? [];
		const apiKeyId = ctx.authInfo?.clientId;
		for (const tool of tools) {
			if (!scopeAllows(scopes, tool.scope)) continue;
			if (!roleAllows(user.role, tool.roles)) continue;
			server.registerTool(tool.name, { description: tool.description, inputSchema: tool.inputSchema, annotations: tool.annotations }, (input) => {
				if (!tool.annotations.readOnlyHint) log.info({ tool: tool.name, apiKeyId }, "MCP write tool called");
				return mcpAdapter(tool.handler, toRequestParts(tool, input), user, log);
			});
		}
		return server;
	});
	const node = toNodeHandler(handler);

	return (req: Request, res: Response) => node(req, res, req.body);
};
