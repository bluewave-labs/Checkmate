import { describe, expect, it } from "@jest/globals";
import { toOptionalDateString } from "../../../src/utils/mongoMappers.ts";

describe("toOptionalDateString", () => {
	it("returns an ISO string for a date", () => {
		expect(toOptionalDateString(new Date("2027-01-01T00:00:00.000Z"))).toBe("2027-01-01T00:00:00.000Z");
	});

	it("returns an ISO string for a date string", () => {
		expect(toOptionalDateString("2027-01-01")).toBe("2027-01-01T00:00:00.000Z");
	});

	it.each([undefined, null])("returns undefined for %s, not the epoch", (value) => {
		expect(toOptionalDateString(value)).toBeUndefined();
	});
});
