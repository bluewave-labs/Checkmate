import { z } from "zod";
import { ALL_RESOURCES, ApiKeyRoles, ApiKeyScopeActions } from "@/domain/api-keys/api-key.type.js";

const SCOPE_PATTERN = new RegExp(`^(\\${ALL_RESOURCES}|[a-z][a-z-]*):(${ApiKeyScopeActions.join("|")})$`);

export const apiKeyScopeSchema = z.string().regex(SCOPE_PATTERN, "A scope is a resource and an action, eg monitors:read");

export const apiKeySchema = z
	.object({
		id: z.string(),
		teamId: z.string(),
		createdBy: z.string(),
		name: z.string(),
		keyId: z.string(),
		role: z.enum(ApiKeyRoles),
		scopes: z.array(apiKeyScopeSchema),
		expiresAt: z.string().optional(),
		lastUsedAt: z.string().optional(),
		createdAt: z.string(),
		updatedAt: z.string(),
	})
	.meta({ id: "ApiKey" });

export const createdApiKeySchema = z.object({ apiKey: apiKeySchema, key: z.string() }).meta({ id: "CreatedApiKey" });

export const currentApiKeySchema = z
	.object({
		version: z.string(),
		teamId: z.string(),
		name: z.string(),
		role: z.enum(ApiKeyRoles),
		scopes: z.array(apiKeyScopeSchema),
	})
	.meta({ id: "CurrentApiKey" });
