import { IMaintenanceWindowController } from "@/api/controllers/maintenanceWindowController.js";
import { RouteTable } from "@/api/routes/defineRoutes.js";
import {
	createMaintenanceWindowBodyValidation,
	deleteMaintenanceWindowByIdParamValidation,
	editMaintenanceByIdWindowBodyValidation,
	editMaintenanceWindowByIdParamValidation,
	getMaintenanceWindowByIdParamValidation,
	getMaintenanceWindowsByMonitorIdParamValidation,
	getMaintenanceWindowsByTeamIdQueryValidation,
	maintenanceWindowListResponseSchema,
	maintenanceWindowPageResponseSchema,
} from "@/api/validation/maintenanceWindowValidation.js";
import { maintenanceWindowSchema } from "@/domain/maintenance-windows/maintenance-window.schema.js";
import { maintenanceWindowErrors } from "@/domain/maintenance-windows/maintenance-window.errors.js";

export const maintenanceWindowRoutes: RouteTable<IMaintenanceWindowController> = {
	prefix: "/maintenance-window",
	tag: "maintenance-window",
	auth: "jwt",
	apiKey: true,
	routes: [
		{
			method: "post",
			path: "/",
			handler: "createMaintenanceWindows",
			summary: "Create one or more maintenance windows (admin/superadmin)",
			errors: [maintenanceWindowErrors.monitorNotOnTeam],
			roles: ["admin", "superadmin"],
			body: createMaintenanceWindowBodyValidation,
			mcp: {
				name: "create_maintenance_window",
				description:
					"Schedule a maintenance window: a period when the given monitors raise no incidents. monitors takes ids from list_monitors. start and end are ISO 8601 date-times, and end must be after start. duration and durationUnit must describe the same length as start to end. repeat is in milliseconds: 0 for a one-time window, 86400000 for daily, 604800000 for weekly. A one-time window must end in the future.",
			},
		},
		{
			method: "get",
			path: "/team",
			handler: "getMaintenanceWindowsByTeamId",
			summary: "List maintenance windows for the caller's team",
			query: getMaintenanceWindowsByTeamIdQueryValidation,
			response: maintenanceWindowPageResponseSchema,
			mcp: {
				name: "list_maintenance_windows",
				description:
					"List the team's maintenance windows: scheduled periods when monitors are paused and do not raise incidents. Set active to true to see only the windows currently switched on.",
			},
		},
		{
			method: "get",
			path: "/monitor/:monitorId",
			handler: "getMaintenanceWindowsByMonitorId",
			summary: "List maintenance windows for a monitor",
			params: getMaintenanceWindowsByMonitorIdParamValidation,
			response: maintenanceWindowListResponseSchema,
		},
		{
			method: "get",
			path: "/:id",
			handler: "getMaintenanceWindowById",
			summary: "Get a maintenance window by id",
			errors: [maintenanceWindowErrors.notFound],
			params: getMaintenanceWindowByIdParamValidation,
			response: maintenanceWindowSchema,
		},
		{
			method: "patch",
			path: "/:id",
			handler: "editMaintenanceWindow",
			summary: "Edit a maintenance window (admin/superadmin)",
			errors: [
				maintenanceWindowErrors.monitorNotOnTeam,
				maintenanceWindowErrors.notFound,
				maintenanceWindowErrors.endNotAfterStart,
				maintenanceWindowErrors.endInPast,
			],
			roles: ["admin", "superadmin"],
			params: editMaintenanceWindowByIdParamValidation,
			body: editMaintenanceByIdWindowBodyValidation,
			response: maintenanceWindowSchema,
			mcp: {
				name: "edit_maintenance_window",
				description:
					"Change a maintenance window. Needs an id from list_maintenance_windows. Send only the fields to change. Set active to false to switch a window off without deleting it. start and end are ISO 8601 date-times; repeat is in milliseconds, 0 for one-time.",
			},
		},
		{
			method: "delete",
			path: "/:id",
			handler: "deleteMaintenanceWindow",
			summary: "Delete a maintenance window (admin/superadmin)",
			errors: [maintenanceWindowErrors.notFound],
			roles: ["admin", "superadmin"],
			params: deleteMaintenanceWindowByIdParamValidation,
			mcp: {
				name: "delete_maintenance_window",
				description:
					"Delete a maintenance window for good. Needs an id from list_maintenance_windows. To switch one off and keep it, use edit_maintenance_window with active set to false.",
			},
		},
	],
};
