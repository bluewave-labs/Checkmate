import type { IApiKeysController } from "@/api/controllers/apiKeyController.js";
import type { RouteTable } from "@/api/routes/defineRoutes.js";
import { apiKeyListResponseSchema, createApiKeyBodyValidation, deleteApiKeyParamValidation } from "@/api/validation/index.js";
import { createdApiKeySchema, currentApiKeySchema } from "@/domain/api-keys/api-key.schema.js";
import { apiKeyErrors } from "@/domain/api-keys/api-key.errors.js";

export const apiKeyRoutes: RouteTable<IApiKeysController> = {
	prefix: "/api-keys",
	tag: "api-keys",
	auth: "jwt",
	routes: [
		{
			method: "post",
			path: "/",
			handler: "createApiKey",
			summary: "Create an API key. The key is returned once and cannot be read again",
			body: createApiKeyBodyValidation,
			roles: ["admin", "superadmin"],
			response: createdApiKeySchema,
		},
		{
			method: "get",
			path: "/",
			handler: "getApiKeysByTeamId",
			summary: "List the team's API keys",
			roles: ["admin", "superadmin"],
			response: apiKeyListResponseSchema,
		},
		{
			method: "delete",
			path: "/:id",
			handler: "deleteApiKey",
			summary: "Delete an API key",
			errors: [apiKeyErrors.notFound],
			roles: ["admin", "superadmin"],
			params: deleteApiKeyParamValidation,
		},
		{
			method: "get",
			path: "/current",
			handler: "getCurrentApiKey",
			summary: "Describe the API key making the request, and the server version",
			apiKey: true,
			scope: null,
			errors: [apiKeyErrors.keyRequired],
			response: currentApiKeySchema,
		},
	],
};
