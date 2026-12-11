import { describe, expect, it } from "@jest/globals";
import { z } from "zod";
import { refineSecretClear } from "../../../src/api/validation/shared.ts";

const schema = z
	.object({
		name: z.string().optional(),
		token: z.string().optional(),
		clearToken: z.boolean().optional(),
	})
	.superRefine(refineSecretClear("token", "clearToken"));

describe("validation shared", () => {
	describe("refineSecretClear", () => {
		it("accepts a body with neither the secret nor the clear flag", () => {
			expect(schema.safeParse({ name: "Renamed" }).success).toBe(true);
		});

		it("accepts the secret alone", () => {
			expect(schema.safeParse({ token: "next" }).success).toBe(true);
		});

		it("accepts the clear flag alone", () => {
			expect(schema.safeParse({ clearToken: true }).success).toBe(true);
		});

		it("accepts the secret with the clear flag false", () => {
			expect(schema.safeParse({ token: "next", clearToken: false }).success).toBe(true);
		});

		it("accepts the clear flag with an empty or blank secret", () => {
			for (const token of ["", "   ", "\t"]) {
				expect(schema.safeParse({ token, clearToken: true }).success).toBe(true);
			}
		});

		it("rejects the secret sent with the clear flag", () => {
			const result = schema.safeParse({ token: "next", clearToken: true });

			expect(result.success).toBe(false);
			expect(result.error?.issues).toHaveLength(1);
			expect(result.error?.issues[0]).toMatchObject({ code: "custom", path: ["clearToken"], message: "Send token or clearToken, not both" });
		});

		it("checks only the fields it is given", () => {
			const other = z
				.object({ token: z.string().optional(), key: z.string().optional(), clearKey: z.boolean().optional() })
				.superRefine(refineSecretClear("key", "clearKey"));

			expect(other.safeParse({ token: "next", clearKey: true }).success).toBe(true);
			expect(other.safeParse({ key: "next", clearKey: true }).success).toBe(false);
		});

		it("reports each secret when two refinements are chained", () => {
			const two = z
				.object({
					token: z.string().optional(),
					clearToken: z.boolean().optional(),
					key: z.string().optional(),
					clearKey: z.boolean().optional(),
				})
				.superRefine(refineSecretClear("token", "clearToken"))
				.superRefine(refineSecretClear("key", "clearKey"));

			const result = two.safeParse({ token: "a", clearToken: true, key: "b", clearKey: true });

			expect(result.error?.issues.map((issue) => issue.path)).toEqual([["clearToken"], ["clearKey"]]);
		});

		it("leaves the schema an object schema", () => {
			expect(schema).toBeInstanceOf(z.ZodObject);
			expect(Object.keys(schema.shape)).toEqual(["name", "token", "clearToken"]);
		});
	});
});
