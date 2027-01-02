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
			mcp: {
				name: "create_tag",
				description:
					"Create a tag for grouping monitors. name must be unique in the team. color is optional and takes a 6-digit hex value such as #13715B. To put the tag on a monitor, send its id in tags with create_monitor or edit_monitor.",
			},
		},
		{
			method: "get",
			path: "/team",
			handler: "getTagsByTeamId",
			summary: "List the team's tags",
			response: tagListResponseSchema,
			mcp: {
				name: "list_tags",
				description:
					"List the team's tags: id, name and color. Use the ids in the tags field of create_monitor and edit_monitor, and to filter list_monitors.",
			},
		},
		{
			method: "get",
			path: "/:id",
			handler: "getTagById",
			summary: "Get a tag",
			errors: [tagErrors.notFound],
			params: getTagByIdParamValidation,
			response: tagSchema,
			mcp: { name: "get_tag", description: "Get one tag: id, name and color. Needs an id from list_tags." },
		},
		{
			method: "patch",
			path: "/:id",
			handler: "editTag",
			summary: "Edit a tag",
			errors: [tagErrors.notFound, tagErrors.nameTaken],
			params: editTagParamValidation,
			body: editTagBodyValidation,
			roles: ["admin", "superadmin"],
			response: tagSchema,
			mcp: {
				name: "edit_tag",
				description: "Rename a tag or change its color. Needs its id from list_tags. name must be sent every time, changed or not.",
			},
		},
		{
			method: "delete",
			path: "/:id",
			handler: "deleteTag",
			summary: "Delete a tag",
			errors: [tagErrors.notFound],
			roles: ["admin", "superadmin"],
			params: deleteTagParamValidation,
			mcp: {
				name: "delete_tag",
				description:
					"Delete a tag and remove it from every monitor that has it. This cannot be undone. Needs an id from list_tags. The monitors themselves are not affected.",
			},
		},
	],
};
