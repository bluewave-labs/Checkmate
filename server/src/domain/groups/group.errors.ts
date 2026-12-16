import type { ErrorDefinition } from "@/utils/AppError.js";

export const groupErrors = {
	notFound: { status: 404, description: "Group not found" },
	nameTaken: { status: 409, description: "A group with that name already exists" },
} satisfies Record<string, ErrorDefinition>;
