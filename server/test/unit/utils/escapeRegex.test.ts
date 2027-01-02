import { describe, expect, it } from "@jest/globals";
import { escapeRegex } from "../../../src/utils/escapeRegex.ts";

describe("escapeRegex", () => {
	it("escapes every regex metacharacter", () => {
		const input = ".*+?^${}()|[]\\";

		expect(new RegExp(`^${escapeRegex(input)}$`).test(input)).toBe(true);
	});

	it("leaves plain text unchanged", () => {
		expect(escapeRegex("my monitor-01")).toBe("my monitor-01");
	});
});
