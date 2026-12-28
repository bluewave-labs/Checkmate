import { z } from "zod";
import { UserRoles } from "@/domain/users/user.type.js";
import { nameValidation, lowercaseEmailValidation, passwordValidation, booleanCoercion } from "@/api/validation/shared.js";
import { userExample, userResponseSchema } from "@/domain/users/user.schema.js";

//****************************************
// User Validations
//****************************************

export const getUserByIdParamValidation = z.object({
	userId: z.string().min(1, "User ID is required"),
});

export const editUserByIdParamValidation = z.object({
	userId: z.string().min(1, "User ID is required"),
});

export const editUserByIdBodyValidation = z.object({
	firstName: nameValidation,
	lastName: nameValidation,
	role: z.array(z.enum(UserRoles)).min(1, "At least one role is required"),
});

export const editSuperadminUserByIdBodyValidation = z.object({
	firstName: nameValidation,
	lastName: nameValidation,
	role: z.array(z.enum(UserRoles)).min(1, "At least one role is required"),
});

export const editUserPasswordByIdBodyValidation = z.object({
	password: passwordValidation,
});

export const createUserBodyValidation = z.object({
	firstName: nameValidation,
	lastName: nameValidation,
	email: lowercaseEmailValidation,
	password: passwordValidation,
	role: z.array(z.enum(UserRoles)).min(1, "At least one role is required"),
});

export const editUserBodyValidation = z
	.object({
		firstName: nameValidation.optional(),
		lastName: nameValidation.optional(),
		email: lowercaseEmailValidation.optional(),
		profilePicture: z.string().optional(),
		password: passwordValidation.optional(),
		newPassword: passwordValidation.optional(),
		deleteProfileImage: booleanCoercion.optional(),
		whatsNewSeen: z.string().trim().min(1).max(64).optional(),
	})
	// Changing a password requires both the current password and the new one.
	// The service only runs the change-password flow when both are present, so
	// reject a half-filled request
	.refine((data) => (data.password === undefined) === (data.newPassword === undefined), {
		message: "Both current password and new password are required to change your password",
		path: ["newPassword"],
	});

export const editUserResponseSchema = userResponseSchema.extend({ token: z.string().optional() }).meta({ id: "EditedUser", example: userExample });

export const userListResponseSchema = z.array(userResponseSchema);
