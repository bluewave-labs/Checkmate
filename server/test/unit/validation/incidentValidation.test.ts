import { describe, expect, it } from "@jest/globals";
import { getIncidentSummaryQueryValidation, getUnseenIncidentsQueryValidation } from "../../../src/api/validation/incidentValidation.ts";

describe("incidentValidation", () => {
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
