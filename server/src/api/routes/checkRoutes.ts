import { ICheckController } from "@/api/controllers/checkController.js";
import { RouteTable } from "@/api/routes/defineRoutes.js";
import {
	getChecksSummaryByTeamIdQueryValidation,
	getTeamChecksQueryValidation,
	deletedCountResponseSchema,
	getChecksParamValidation,
	getChecksQueryValidation,
	deleteChecksParamValidation,
} from "@/api/validation/checkValidation.js";
import { checksPageSchema, checksSummarySchema } from "@/domain/checks/check.schema.js";
import { monitorErrors } from "@/domain/monitors/monitor.errors.js";

export const checkRoutes: RouteTable<ICheckController> = {
	prefix: "/checks",
	tag: "checks",
	auth: "jwt",
	apiKey: true,
	routes: [
		{
			method: "get",
			path: "/team/summary",
			handler: "getChecksSummaryByTeamId",
			summary: "Aggregate check summary for the caller's team",
			query: getChecksSummaryByTeamIdQueryValidation,
			response: checksSummarySchema,
		},
		{
			method: "get",
			path: "/team",
			handler: "getChecksByTeam",
			summary: "List checks across the team",
			query: getTeamChecksQueryValidation,
			response: checksPageSchema,
		},
		{
			method: "delete",
			path: "/team",
			handler: "deleteChecksByTeamId",
			summary: "Delete all checks for the team (admin/superadmin)",
			roles: ["admin", "superadmin"],
			response: deletedCountResponseSchema,
		},
		{
			method: "get",
			path: "/:monitorId",
			handler: "getChecksByMonitor",
			summary: "List checks for a monitor",
			errors: [monitorErrors.notFound],
			params: getChecksParamValidation,
			query: getChecksQueryValidation,
			response: checksPageSchema,
			mcp: {
				name: "list_checks",
				description:
					"List the individual check results for one monitor over a date range, one page at a time. Each check records whether the monitor was up, its response time and any error. Needs a monitorId from list_monitors. page starts at 0; use rowsPerPage 25 unless asked otherwise. Set filter to down to see only failures.",
			},
		},
		{
			method: "delete",
			path: "/:monitorId",
			handler: "deleteChecks",
			summary: "Delete checks for a monitor (admin/superadmin)",
			errors: [monitorErrors.notFound],
			roles: ["admin", "superadmin"],
			params: deleteChecksParamValidation,
			response: deletedCountResponseSchema,
		},
	],
};
