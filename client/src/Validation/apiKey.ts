import { z } from "zod";
import { ApiKeyAccessLevels, ApiKeyRoles } from "@/Types/ApiKey";

export const apiKeySchema = z.object({
	name: z
		.string()
		.trim()
		.min(1, "Please enter a name")
		.max(100, "Name must be 100 characters or fewer"),
	role: z.enum(ApiKeyRoles),
	access: z.enum(ApiKeyAccessLevels),
});

export type ApiKeyFormData = z.infer<typeof apiKeySchema>;
