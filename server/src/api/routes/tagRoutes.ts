// server/src/api/routes/tagRoutes.ts
import type { ITagsController } from "@/api/controllers/tagController.js";
import type { RouteTable } from "@/api/routes/defineRoutes.js";
import {
	createTagBodyValidation,
	editTagBodyValidation,
	getTagByIdParamValidation,
	editTagParamValidation,
	deleteTagParamValidation,
	tagListResponseSchema,
} from "@/api/validation/index.js";
import { tagSchema } from "@/domain/tags/tag.schema.js";
import { tagErrors } from "@/domain/tags/tag.errors.js";

export const tagRoutes: RouteTable<ITagsController> = {
	prefix: "/tags",
	tag: "tags",
	auth: "jwt",
	apiKey: true,
	routes: [
		{
			method: "post",
			path: "/",
			handler: "createTag",
			summary: "Create a tag",
			errors: [tagErrors.nameTaken],
			body: createTagBodyValidation,
			roles: ["admin", "superadmin"],
			response: tagSchema,
		},
		{ method: "get", path: "/team", handler: "getTagsByTeamId", summary: "List the team's tags", response: tagListResponseSchema },
		{
			method: "get",
			path: "/:id",
			handler: "getTagById",
			mcp: { name: "get_tag", description: "Get one tag: id, name and color. Needs an id from list_tags." },
			summary: "Get a tag",
			errors: [tagErrors.notFound],
			params: getTagByIdParamValidation,
			response: tagSchema,
		},
		{
			method: "patch",
			path: "/:id",
			handler: "editTag",
			summary: "Edit a tag",
			errors: [tagErrors.notFound],
			params: editTagParamValidation,
			body: editTagBodyValidation,
			roles: ["admin", "superadmin"],
			response: tagSchema,
		},
		{
			method: "delete",
			path: "/:id",
			handler: "deleteTag",
			summary: "Delete a tag",
			errors: [tagErrors.notFound],
			roles: ["admin", "superadmin"],
			params: deleteTagParamValidation,
		},
	],
};
