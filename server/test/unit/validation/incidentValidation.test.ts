import { describe, expect, it } from "@jest/globals";
import { getIncidentSummaryQueryValidation, getLatestIncidentsQueryValidation } from "../../../src/api/validation/incidentValidation.ts";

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

	describe("getLatestIncidentsQueryValidation", () => {
		it("defaults an absent limit to 20", () => {
			expect(getLatestIncidentsQueryValidation.parse({})).toEqual({ limit: 20 });
		});

		it("reads a limit from a query string", () => {
			expect(getLatestIncidentsQueryValidation.parse({ limit: "50" })).toEqual({ limit: 50 });
		});

		it.each(["0", "-1", "1.5", "51", "abc"])("rejects a limit of %s", (limit) => {
			expect(() => getLatestIncidentsQueryValidation.parse({ limit })).toThrow();
		});
	});
});
