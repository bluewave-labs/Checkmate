import type { z } from "zod";
import type { apiKeySchema } from "@/domain/api-keys/api-key.schema.js";
import type { AuthenticatedUser, UserRole } from "@/domain/users/user.type.js";
import { MS_PER_HOUR } from "@/utils/time.js";

export const ApiKeyScopeActions = ["read", "write"] as const;
export type ApiKeyScopeAction = (typeof ApiKeyScopeActions)[number];

export const ALL_RESOURCES = "*";

export const API_KEY_PREFIX = "ckm_";
export const API_KEY_ID_BYTES = 9;
export const API_KEY_SECRET_BYTES = 32;
export const API_KEY_ID_LENGTH = (API_KEY_ID_BYTES * 4) / 3;
export const API_KEY_LAST_USED_INTERVAL_MS = MS_PER_HOUR;
export const ApiKeyRoles = ["user", "admin"] as const satisfies readonly UserRole[];
export type ApiKeyRole = (typeof ApiKeyRoles)[number];

export type ApiKey = z.infer<typeof apiKeySchema>;
export type NewApiKey = Pick<ApiKey, "teamId" | "createdBy" | "name" | "keyId" | "role" | "scopes" | "expiresAt"> & { secretHash: string };

export const toApiKeyUser = (apiKey: ApiKey): AuthenticatedUser => ({
	id: apiKey.createdBy,
	teamId: apiKey.teamId,
	role: [apiKey.role],
	email: `API key: ${apiKey.name}`,
});

export const formatApiKey = (keyId: string, secret: string): string => `${API_KEY_PREFIX}${keyId}_${secret}`;

export const parseApiKey = (key: string): { keyId: string; secret: string } | null => {
	if (!key.startsWith(API_KEY_PREFIX)) return null;
	const idEnd = API_KEY_PREFIX.length + API_KEY_ID_LENGTH;
	const keyId = key.slice(API_KEY_PREFIX.length, idEnd);
	const secret = key.slice(idEnd + 1);
	if (keyId.length !== API_KEY_ID_LENGTH || key[idEnd] !== "_" || !secret) return null;
	return { keyId, secret };
};

export type ApiKeyScope = `${string}:${ApiKeyScopeAction}`;

// Rule for legacy keys created without a role
const WRITE_SUFFIX = ":write";

export const toApiKeyRole = (scopes: readonly string[]): ApiKeyRole => {
	if (scopes.some((scope) => scope.endsWith(WRITE_SUFFIX))) return "admin";
	return "user";
};

export const toScope = (resource: string, action: ApiKeyScopeAction): ApiKeyScope => `${resource}:${action}`;

const grants = (granted: readonly string[], resource: string, action: ApiKeyScopeAction): boolean =>
	granted.includes(toScope(resource, action)) || granted.includes(toScope(ALL_RESOURCES, action));

export const scopeAllows = (granted: readonly string[], required: ApiKeyScope): boolean => {
	const separator = required.lastIndexOf(":");
	const resource = required.slice(0, separator);
	if (grants(granted, resource, "write")) return true;
	if (required.slice(separator + 1) === "write") return false;
	return grants(granted, resource, "read");
};

// A scope is formatted as resource:action, eg monitors:read, incidents:write etc
// An API key entry in the DB will have an array of scopes, eg ["monitors:read", "incidents:read", "maintenance-window:write"]
// Wildcard grants all resources, eg *.read or *.write
