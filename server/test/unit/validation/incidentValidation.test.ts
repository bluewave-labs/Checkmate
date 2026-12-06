import { describe, expect, it } from "@jest/globals";
import { getIncidentSummaryQueryValidation } from "../../../src/api/validation/incidentValidation.ts";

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
});
