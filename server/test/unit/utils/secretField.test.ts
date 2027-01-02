import { describe, expect, it } from "@jest/globals";
import { SecretActions, toSecretAction } from "../../../src/utils/secretField.ts";

describe("secretField", () => {
	describe("SecretActions", () => {
		it("lists the three actions", () => {
			expect(SecretActions).toEqual(["keep", "replace", "clear"]);
		});
	});

	describe("toSecretAction", () => {
		it("keeps when there is no value and no clear flag", () => {
			expect(toSecretAction(undefined, undefined)).toBe("keep");
		});

		it("keeps when the value is empty", () => {
			expect(toSecretAction("", undefined)).toBe("keep");
		});

		it("keeps when the value is only whitespace", () => {
			for (const value of [" ", "   ", "\t", "\n"]) {
				expect(toSecretAction(value, undefined)).toBe("keep");
			}
		});

		it("keeps when the value is empty and the clear flag is false", () => {
			expect(toSecretAction("", false)).toBe("keep");
		});

		it("replaces when there is a value", () => {
			expect(toSecretAction("next", undefined)).toBe("replace");
		});

		it("replaces when the value has surrounding spaces", () => {
			expect(toSecretAction("  next  ", undefined)).toBe("replace");
		});

		it("replaces when there is a value and the clear flag is false", () => {
			expect(toSecretAction("next", false)).toBe("replace");
		});

		it("clears when the clear flag is set and there is no value", () => {
			expect(toSecretAction(undefined, true)).toBe("clear");
		});

		it("clears when the clear flag is set and the value is empty", () => {
			expect(toSecretAction("", true)).toBe("clear");
		});

		it("clears when the clear flag is set with a value", () => {
			expect(toSecretAction("next", true)).toBe("clear");
		});
	});
});
