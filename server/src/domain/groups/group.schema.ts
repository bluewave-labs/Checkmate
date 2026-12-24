import { z } from "zod";

export const groupSchema = z
	.object({
		id: z.string(),
		teamId: z.string(),
		name: z.string(),
		createdAt: z.string(),
		updatedAt: z.string(),
	})
	.meta({ id: "Group" });
