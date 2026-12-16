import { z } from "zod";

export const groupSchema = z.object({
	name: z
		.string()
		.trim()
		.min(1, "Please enter a group name")
		.max(50, "Group name must be at most 50 characters"),
});

export type GroupFormData = z.infer<typeof groupSchema>;
