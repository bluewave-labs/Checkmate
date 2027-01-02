import { describe, expect, it } from "@jest/globals";
import {
	getIncidentsByTeamQueryValidation,
	getIncidentSummaryQueryValidation,
	getUnseenIncidentsQueryValidation,
	incidentIdParamValidation,
} from "../../../src/api/validation/incidentValidation.ts";

describe("incidentValidation", () => {
	describe("ids", () => {
		const page = { sortOrder: "desc", page: "0", rowsPerPage: "10" };

		it("accepts a 24 character hex id", () => {
			const id = "64c000000000000000000001";
			expect(incidentIdParamValidation.parse({ incidentId: id })).toEqual({ incidentId: id });
			expect(getIncidentsByTeamQueryValidation.parse({ ...page, monitorId: id }).monitorId).toBe(id);
		});

		it.each(["abc", "not-an-id", "64c00000000000000000000z"])("rejects %s", (id) => {
			expect(() => incidentIdParamValidation.parse({ incidentId: id })).toThrow("Must be a valid incident ID");
			expect(getIncidentsByTeamQueryValidation.safeParse({ ...page, monitorId: id }).success).toBe(false);
		});

		it("still accepts an empty monitor filter", () => {
			expect(getIncidentsByTeamQueryValidation.parse({ ...page, monitorId: "" }).monitorId).toBe("");
		});
	});

	describe("getIncidentSummaryQueryValidation", () => {
		it("defaults an absent limit to 10", () => {
			expect(getIncidentSummaryQueryValidation.parse({})).toEqual({ limit: 10 });
		});

		it("reads a limit from a query string", () => {
			expect(getIncidentSummaryQueryValidation.parse({ limit: "5" })).toEqual({ limit: 5 });
		});

		it.each(["0", "-1", "1.5", "abc"])("rejects a limit of %s", (limit) => {
			expect(() => getIncidentSummaryQueryValidation.parse({ limit })).toThrow();
		});
	});

	describe("getUnseenIncidentsQueryValidation", () => {
		it("leaves days undefined when absent", () => {
			expect(getUnseenIncidentsQueryValidation.parse({})).toEqual({});
		});

		it.each([
			["1", 1],
			["7", 7],
			["30", 30],
		])("reads %s days from a query string", (days, expected) => {
			expect(getUnseenIncidentsQueryValidation.parse({ days })).toEqual({ days: expected });
		});

		it.each(["0", "31", "-1", "1.5", "abc"])("rejects %s days", (days) => {
			expect(() => getUnseenIncidentsQueryValidation.parse({ days })).toThrow();
		});
	});
});
