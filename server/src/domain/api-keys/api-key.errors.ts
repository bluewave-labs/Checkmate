import type { ErrorDefinition } from "@/utils/AppError.js";

export const apiKeyErrors = {
	notFound: { status: 404, description: "API key not found" },
	keyRequired: { status: 403, description: "This endpoint is for requests made with an API key" },
} satisfies Record<string, ErrorDefinition>;
