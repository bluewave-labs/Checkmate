import { z } from "zod";
import { apiKeySchema, apiKeyScopeSchema } from "@/domain/api-keys/api-key.schema.js";
import { ApiKeyRoles } from "@/domain/api-keys/api-key.type.js";

//****************************************
// API Key Validations
//****************************************

export const createApiKeyBodyValidation = z.object({
	name: z.string().trim().min(1, "Name is required").max(100, "Name must be 100 characters or fewer"),
	role: z.enum(ApiKeyRoles).optional(),
	scopes: z.array(apiKeyScopeSchema).min(1, "At least one scope is required"),
	expiresAt: z.iso
		.datetime()
		.refine((value) => new Date(value).getTime() > Date.now(), "Expiry must be in the future")
		.optional(),
});

export const deleteApiKeyParamValidation = z.object({
	id: z.string().min(1, "API key ID is required"),
});

export const apiKeyListResponseSchema = z.array(apiKeySchema);
