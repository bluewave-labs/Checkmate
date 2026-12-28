import { z } from "zod";
import { booleanCoercion, monitorIdValidation, objectIdValidation } from "./shared.js";
import { DateRanges, SortOrders } from "@/types/query.js";
import { incidentSchema, incidentSummaryItemSchema } from "@/domain/incidents/incident.schema.js";
import { monitorResponseSchema } from "@/domain/monitors/monitor.schema.js";
import { userResponseSchema } from "@/domain/users/user.schema.js";
import { IncidentResolutionTypes } from "@/domain/incidents/incident.type.js";

//****************************************
// Incident Validations
//****************************************

export const getIncidentsByTeamQueryValidation = z.object({
	sortOrder: z.enum(SortOrders),
	dateRange: z.enum(DateRanges).default("all"),
	page: z.coerce.number().int().min(0),
	rowsPerPage: z.coerce.number().int().min(1),
	status: booleanCoercion.optional(),
	monitorId: z.union([monitorIdValidation, z.literal("")]).optional(),
	resolutionType: z.enum(IncidentResolutionTypes).optional(),
});

export const getIncidentSummaryQueryValidation = z.object({
	limit: z.coerce.number().int().min(1).default(10),
});

export const incidentIdParamValidation = z.object({
	incidentId: objectIdValidation("Must be a valid incident ID"),
});

export const resolveIncidentBodyValidation = z.object({
	comment: z.string().optional(),
});

export const getUnseenIncidentsQueryValidation = z.object({
	days: z.coerce.number().int().min(1).max(30).optional(),
});

export const incidentListResponseSchema = z.object({
	incidents: z.array(incidentSchema),
	count: z.number(),
});

export const incidentDetailResponseSchema = z.object({
	incident: incidentSchema,
	monitor: monitorResponseSchema,
	user: userResponseSchema.or(z.null()),
});

export const unseenIncidentCountResponseSchema = z.object({ count: z.number() });

export const unseenIncidentsResponseSchema = z.array(incidentSummaryItemSchema);
