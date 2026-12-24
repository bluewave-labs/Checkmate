import { IStatusPageController } from "@/api/controllers/statusPageController.js";
import { RouteTable } from "@/api/routes/defineRoutes.js";
import {
	createStatusPageBodyValidation,
	getPublicMonitorIncidentsParamValidation,
	getPublicMonitorIncidentsQueryValidation,
	getStatusPageParamValidation,
	getStatusPageQueryValidation,
	publicMonitorIncidentsResponseSchema,
	resolveStatusPageQueryValidation,
	statusPageIdParamValidation,
	statusPageListResponseSchema,
} from "@/api/validation/statusPageValidation.js";
import { publicStatusPagePayloadSchema, statusPageSchema } from "@/domain/status-pages/status-page.schema.js";
import { statusPageErrors } from "@/domain/status-pages/status-page.errors.js";
import { monitorErrors } from "@/domain/monitors/monitor.errors.js";

export const statusPageRoutes: RouteTable<IStatusPageController> = {
	prefix: "/status-page",
	tag: "status-page",
	auth: "jwt",
	apiKey: true,
	routes: [
		{
			method: "get",
			path: "/team",
			handler: "getStatusPagesByTeamId",
			summary: "List status pages for the caller's team",
			response: statusPageListResponseSchema,
			mcp: {
				name: "list_status_pages",
				description:
					"List the team's status pages with their settings: name, url, the monitors shown, and whether each is published. For the live state of the monitors on a page use get_monitor_statuses.",
			},
		},
		{
			method: "post",
			path: "/",
			handler: "createStatusPage",
			summary: "Create a status page, logo upload optional (admin/superadmin)",
			errors: [statusPageErrors.customDomainIsHost, monitorErrors.notFound],
			roles: ["admin", "superadmin"],
			upload: "logo",
			body: createStatusPageBodyValidation,
			response: statusPageSchema,
			mcp: {
				name: "create_status_page",
				description:
					"Create a status page. Send type, companyName, url, monitors, isPublished and showUptimePercentage. Set showExpirationDates to true to display SSL certificate and domain expiration dates. url is the last part of the page's address and takes letters, numbers, hyphens and underscores. monitors takes at least one monitor id from list_monitors. A logo cannot be set through this tool.",
			},
		},
		{
			method: "put",
			path: "/:id",
			handler: "updateStatusPage",
			summary: "Update a status page, logo upload optional (admin/superadmin)",
			errors: [statusPageErrors.customDomainIsHost, statusPageErrors.notFound, monitorErrors.notFound],
			roles: ["admin", "superadmin"],
			upload: "logo",
			params: statusPageIdParamValidation,
			body: createStatusPageBodyValidation,
			response: statusPageSchema,
			mcp: {
				name: "edit_status_page",
				description:
					"Change a status page. Needs its id from list_status_pages. type, companyName, url, monitors, isPublished and showUptimePercentage must be sent every time, changed or not, so read the page first and send them back. Other fields that are left out keep their values. Send removeLogo as the text true to remove the logo; a logo cannot be set through this tool.",
			},
		},
		{
			method: "get",
			path: "/resolve",
			handler: "resolveStatusPageByDomain",
			summary: "Resolve a published status page by custom domain",
			errors: [statusPageErrors.domainRequired, statusPageErrors.notFound],
			auth: "none",
			query: resolveStatusPageQueryValidation,
			response: publicStatusPagePayloadSchema,
		},
		{
			method: "get",
			path: "/:url",
			handler: "getStatusPageByUrl",
			summary: "Get a public status page by its URL slug",
			errors: [statusPageErrors.unpublished, statusPageErrors.notFound],
			auth: "statusPage",
			params: getStatusPageParamValidation,
			query: getStatusPageQueryValidation,
			response: publicStatusPagePayloadSchema,
		},
		{
			method: "get",
			path: "/:url/incidents/:monitorId",
			handler: "getPublicMonitorIncidents",
			summary: "Get incidents for one monitor on a public status page",
			errors: [statusPageErrors.unpublished, statusPageErrors.notFound, statusPageErrors.monitorNotOnPage],
			auth: "statusPage",
			params: getPublicMonitorIncidentsParamValidation,
			query: getPublicMonitorIncidentsQueryValidation,
			response: publicMonitorIncidentsResponseSchema,
		},
		{
			method: "delete",
			path: "/:id",
			handler: "deleteStatusPage",
			mcp: {
				name: "delete_status_page",
				description: "Delete a status page. This cannot be undone. Needs an id from list_status_pages. The monitors on it are not affected.",
			},
			summary: "Delete a status page (admin/superadmin)",
			errors: [statusPageErrors.notFound],
			roles: ["admin", "superadmin"],
			params: statusPageIdParamValidation,
		},
	],
};
