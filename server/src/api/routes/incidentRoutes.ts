import { IIncidentController } from "@/api/controllers/incidentController.js";
import { RouteTable } from "@/api/routes/defineRoutes.js";
import {
	getIncidentsByTeamQueryValidation,
	getIncidentSummaryQueryValidation,
	incidentIdParamValidation,
	resolveIncidentBodyValidation,
	incidentListResponseSchema,
	incidentDetailResponseSchema,
	unseenIncidentCountResponseSchema,
	unseenIncidentsResponseSchema,
	getUnseenIncidentsQueryValidation,
} from "@/api/validation/incidentValidation.js";

import { incidentSchema, incidentSummarySchema } from "@/domain/incidents/incident.schema.js";
import { incidentErrors } from "@/domain/incidents/incident.errors.js";
import { monitorErrors } from "@/domain/monitors/monitor.errors.js";
import { userErrors } from "@/domain/users/user.errors.js";

export const incidentRoutes: RouteTable<IIncidentController> = {
	prefix: "/incidents",
	tag: "incidents",
	auth: "jwt",
	apiKey: true,
	routes: [
		{
			method: "get",
			path: "/team",
			handler: "getIncidentsByTeam",
			summary: "List incidents for the caller's team",
			query: getIncidentsByTeamQueryValidation,
			response: incidentListResponseSchema,
			mcp: {
				name: "list_incidents",
				description:
					"List the team's incidents, newest or oldest first, one page at a time. An incident is a period when a monitor was down. Set status to true for ongoing incidents or false for resolved ones, and monitorId to see one monitor's incidents. page starts at 0; use rowsPerPage 25 unless asked otherwise.",
			},
		},
		{
			method: "get",
			path: "/team/summary",
			handler: "getIncidentSummary",
			summary: "Incident summary for the caller's team",
			query: getIncidentSummaryQueryValidation,
			response: incidentSummarySchema,
		},

		{
			method: "get",
			path: "/:incidentId",
			handler: "getIncidentById",
			summary: "Get an incident by id",
			errors: [incidentErrors.notFound, monitorErrors.notFound, userErrors.notFound],
			params: incidentIdParamValidation,
			response: incidentDetailResponseSchema,
			mcp: {
				name: "get_incident",
				description: "Get one incident with its monitor and, if it was resolved manually, who resolved it. Needs an incidentId from list_incidents.",
			},
		},
		{
			method: "get",
			path: "/team/unseen-count",
			handler: "getUnseenCount",
			summary: "Number of incidents that started or ended since the caller last viewed their notifications",
			errors: [userErrors.notFound],
			apiKey: false,
			response: unseenIncidentCountResponseSchema,
		},

		{
			method: "get",
			path: "/team/unseen",
			handler: "getUnseenIncidents",
			query: getUnseenIncidentsQueryValidation,
			summary: "Incidents that started or ended since the caller last viewed their notifications",
			errors: [userErrors.notFound],
			apiKey: false,
			response: unseenIncidentsResponseSchema,
		},

		{
			method: "put",
			path: "/:incidentId/resolve",
			handler: "resolveIncidentManually",
			summary: "Manually resolve an incident (admin/superadmin)",
			roles: ["admin", "superadmin"],
			errors: [incidentErrors.notFound, incidentErrors.alreadyResolved],
			params: incidentIdParamValidation,
			body: resolveIncidentBodyValidation,
			response: incidentSchema,
			mcp: {
				name: "resolve_incident",
				description:
					"Mark an ongoing incident as resolved by hand. Needs an incidentId from list_incidents. comment is optional and is stored with the incident. Fails if the incident is already resolved. This does not change the monitor: if it is still down, no new incident opens until it recovers and goes down again.",
			},
		},
	],
};
