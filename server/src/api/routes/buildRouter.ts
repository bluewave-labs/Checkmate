import { Router, type RequestHandler } from "express";
import type { RouteDef, RouteTable } from "@/api/routes/defineRoutes.js";
import { requiredScope } from "@/api/routes/requiredScope.js";
import { isAllowed } from "@/api/middleware/isAllowed.js";
import { imageUpload } from "@/api/middleware/upload.js";
import type { ApiKeyScope } from "@/domain/api-keys/api-key.type.js";

export type AuthMiddleware = { jwt: RequestHandler; statusPage: RequestHandler; apiKey: (scope: ApiKeyScope) => RequestHandler[] };

const authHandlers = <C>(table: RouteTable<C>, route: RouteDef<C>, middleware: AuthMiddleware): RequestHandler[] => {
	const auth = route.auth ?? table.auth;
	if (auth === "none") return [];
	if (auth === "statusPage") return [middleware.statusPage];

	const acceptsApiKey = route.apiKey ?? table.apiKey;
	if (!acceptsApiKey) return [middleware.jwt];

	return middleware.apiKey(requiredScope(table, route));
};

export const buildRouter = <C>(table: RouteTable<C>, controller: C, middleware: AuthMiddleware): Router => {
	const router = Router();
	for (const r of table.routes) {
		router[r.method](
			r.path,
			...authHandlers(table, r, middleware),
			...(r.roles ? [isAllowed(r.roles)] : []),
			...(r.upload ? [imageUpload.single(r.upload)] : []),
			controller[r.handler] as RequestHandler
		);
	}
	return router;
};
