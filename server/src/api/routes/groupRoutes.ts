import type { IGroupsController } from "@/api/controllers/groupController.js";
import type { RouteTable } from "@/api/routes/defineRoutes.js";
import { groupBodyValidation, groupIdParamValidation, groupListResponseSchema } from "@/api/validation/index.js";
import { groupSchema } from "@/domain/groups/group.schema.js";
import { groupErrors } from "@/domain/groups/group.errors.js";

export const groupRoutes: RouteTable<IGroupsController> = {
	prefix: "/groups",
	tag: "groups",
	auth: "jwt",
	apiKey: true,
	routes: [
		{
			method: "post",
			path: "/",
			handler: "createGroup",
			summary: "Create a monitor group (admin/superadmin)",
			errors: [groupErrors.nameTaken],
			body: groupBodyValidation,
			roles: ["admin", "superadmin"],
			response: groupSchema,
			mcp: {
				name: "create_group",
				description:
					"Create a monitor group, for showing related monitors together on the monitor lists. name must be unique in the team and is at most 50 characters. A monitor is in one group or none.",
			},
		},
		{
			method: "get",
			path: "/team",
			handler: "getGroupsByTeamId",
			summary: "List the team's monitor groups, ordered by name",
			response: groupListResponseSchema,
			mcp: {
				name: "list_groups",
				description: "List the team's monitor groups: id and name, ordered by name. Use this to find a group's id.",
			},
		},
		{
			method: "get",
			path: "/:id",
			handler: "getGroupById",
			summary: "Get a monitor group",
			errors: [groupErrors.notFound],
			params: groupIdParamValidation,
			response: groupSchema,
			mcp: { name: "get_group", description: "Get one monitor group: id and name. Needs an id from list_groups." },
		},
		{
			method: "patch",
			path: "/:id",
			handler: "renameGroup",
			summary: "Rename a monitor group (admin/superadmin)",
			errors: [groupErrors.notFound, groupErrors.nameTaken],
			params: groupIdParamValidation,
			body: groupBodyValidation,
			roles: ["admin", "superadmin"],
			response: groupSchema,
			mcp: {
				name: "rename_group",
				description: "Rename a monitor group. Needs its id from list_groups. The new name must not be used by another group of the team.",
			},
		},
		{
			method: "delete",
			path: "/:id",
			handler: "deleteGroup",
			summary: "Delete a monitor group (admin/superadmin)",
			errors: [groupErrors.notFound],
			roles: ["admin", "superadmin"],
			params: groupIdParamValidation,
			mcp: {
				name: "delete_group",
				description: "Delete a monitor group. This cannot be undone. Needs an id from list_groups. The monitors that were in it are not deleted.",
			},
		},
	],
};
