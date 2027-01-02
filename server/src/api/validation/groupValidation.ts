import { groupIdValidation } from "@/api/validation/shared.js";
import { groupSchema } from "@/domain/groups/group.schema.js";
import { z } from "zod";

//****************************************
// Group Validations
//****************************************

export const groupBodyValidation = z.object({
	name: z.string().trim().min(1, "Group name is required").max(50, "Group name must be at most 50 characters"),
});

export const groupIdParamValidation = z.object({
	id: groupIdValidation,
});

export const groupListResponseSchema = z.array(groupSchema);
