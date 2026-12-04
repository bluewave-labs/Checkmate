import type { RouteDef, RouteTable } from "@/api/routes/defineRoutes.js";
import { toScope, type ApiKeyScope } from "@/domain/api-keys/api-key.type.js";

export const requiredScope = <C>(table: RouteTable<C>, route: RouteDef<C>): ApiKeyScope | null => {
	if (route.scope !== undefined) return route.scope;
	if (route.method !== "get" || route.roles) return toScope(table.tag, "write");
	return toScope(table.tag, "read");
};
