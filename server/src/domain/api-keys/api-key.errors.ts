import type { ErrorDefinition } from "@/utils/AppError.js";

export const apiKeyErrors = {
	notFound: { status: 404, description: "API key not found" },
} satisfies Record<string, ErrorDefinition>;
