import { Router, type RequestHandler } from "express";
import type { RouteDef, RouteTable } from "@/api/routes/defineRoutes.js";
import { requiredScope } from "@/api/routes/requiredScope.js";
import { isAllowed } from "@/api/middleware/isAllowed.js";
import { imageUpload } from "@/api/middleware/upload.js";
import type { ApiKeyScope } from "@/domain/api-keys/api-key.type.js";

export type AuthMiddlewareLookup = { jwt: RequestHandler; statusPage: RequestHandler; apiKey: (scope: ApiKeyScope | null) => RequestHandler[] };

export const acceptsApiKey = <C>(table: RouteTable<C>, route: RouteDef<C>): boolean => {
	const auth = route.auth ?? table.auth;
	if (auth !== "jwt") return false;

	if (route.apiKey !== undefined) return route.apiKey;
	return table.apiKey === true;
};

const getAuthMiddleware = <C>(table: RouteTable<C>, route: RouteDef<C>, authMiddlewareLookup: AuthMiddlewareLookup): RequestHandler[] => {
	const auth = route.auth ?? table.auth;
	if (auth === "none") return [];
	if (auth === "statusPage") return [authMiddlewareLookup.statusPage];

	if (!acceptsApiKey(table, route)) return [authMiddlewareLookup.jwt];

	return authMiddlewareLookup.apiKey(requiredScope(table, route));
};

export const buildRouter = <C>(table: RouteTable<C>, controller: C, authMiddlewareLookup: AuthMiddlewareLookup): Router => {
	const router = Router();
	for (const r of table.routes) {
		router[r.method](
			r.path,
			...getAuthMiddleware(table, r, authMiddlewareLookup),
			...(r.roles ? [isAllowed(r.roles)] : []),
			...(r.upload ? [imageUpload.single(r.upload)] : []),
			controller[r.handler] as RequestHandler
		);
	}
	return router;
};
