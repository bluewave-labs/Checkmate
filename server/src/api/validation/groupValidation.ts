import { groupSchema } from "@/domain/groups/group.schema.js";
import { z } from "zod";

//****************************************
// Group Validations
//****************************************

export const groupBodyValidation = z.object({
	name: z.string().trim().min(1, "Group name is required").max(50, "Group name must be at most 50 characters"),
});

export const groupIdParamValidation = z.object({
	id: z.string().regex(/^[0-9a-fA-F]{24}$/, "Group ID must be a valid id"),
});

export const groupListResponseSchema = z.array(groupSchema);
