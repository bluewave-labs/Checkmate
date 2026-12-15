import { describe, expect, it } from "@jest/globals";
import { appSettingsResponseSchema, updateAppSettingsBodyValidation } from "../../../src/api/validation/settingsValidation.ts";
import { MAX_EGRESS_TARGETS } from "../../../src/domain/egress/egress.type.ts";

describe("settingsValidation", () => {
	describe("updateAppSettingsBodyValidation rollupTTL", () => {
		it.each([1, 30, 365, 366])("accepts %s days", (rollupTTL) => {
			expect(updateAppSettingsBodyValidation.parse({ rollupTTL }).rollupTTL).toBe(rollupTTL);
		});

		it.each([0, -1, 367, 30.5])("rejects %s", (rollupTTL) => {
			expect(() => updateAppSettingsBodyValidation.parse({ rollupTTL })).toThrow();
		});

		it("is optional", () => {
			expect(updateAppSettingsBodyValidation.parse({ checkTTL: 30 }).rollupTTL).toBeUndefined();
		});
	});

	describe("updateAppSettingsBodyValidation egress fields", () => {
		it("accepts a full set of valid egress settings", () => {
			const parsed = updateAppSettingsBodyValidation.parse({
				egressCheckEnabled: true,
				egressCheckTargets: ["1.1.1.1", "dns.google:53", "https://example.com/health"],
			});

			expect(parsed.egressCheckEnabled).toBe(true);
			expect(parsed.egressCheckTargets).toEqual(["1.1.1.1", "dns.google:53", "https://example.com/health"]);
		});

		it("accepts a body with no egress fields", () => {
			expect(() => updateAppSettingsBodyValidation.parse({ checkTTL: 30 })).not.toThrow();
		});

		it("accepts an empty target list (the worker falls back to the default targets)", () => {
			expect(updateAppSettingsBodyValidation.parse({ egressCheckTargets: [] }).egressCheckTargets).toEqual([]);
		});

		it("rejects more targets than the maximum", () => {
			const targets = Array.from({ length: MAX_EGRESS_TARGETS + 1 }, (_, i) => `10.0.0.${i}`);

			expect(() => updateAppSettingsBodyValidation.parse({ egressCheckTargets: targets })).toThrow();
		});

		it("accepts IPv6 targets, bare or bracketed with a port", () => {
			const targets = ["2606:4700:4700::1111", "[2606:4700:4700::1111]", "[2606:4700:4700::1111]:53", "localhost", "localhost:8080"];
			expect(updateAppSettingsBodyValidation.parse({ egressCheckTargets: targets }).egressCheckTargets).toEqual(targets);
		});

		it("rejects targets that are not a host, host:port or http(s) URL", () => {
			for (const target of ["", "   ", "ftp://example.com", "bad host", "1.1.1.1;rm", "http://"]) {
				expect(() => updateAppSettingsBodyValidation.parse({ egressCheckTargets: [target] })).toThrow();
			}
		});

		it("names the rejected target in the message, at its index", () => {
			const result = updateAppSettingsBodyValidation.safeParse({ egressCheckTargets: ["1.1.1.1", "ftp://example.com"] });

			expect(result.success).toBe(false);
			expect(result.error?.issues[0]).toMatchObject({
				path: ["egressCheckTargets", 1],
				message: '"ftp://example.com" is not a hostname or IP address, host:port, or http(s) URL',
			});
		});

		it("rejects malformed addresses that the probe could never reach", () => {
			for (const target of [
				"[1.1.1.1",
				"1.1.1.1]",
				"[::1",
				"::1]",
				"[[::1]]",
				"[not-an-address]:53",
				"999.1.1.1",
				"1.1.1.1:0",
				"1.1.1.1:70000",
				"[::1]:",
			]) {
				expect(() => updateAppSettingsBodyValidation.parse({ egressCheckTargets: [target] })).toThrow();
			}
		});

		it("rejects a non-boolean enabled flag", () => {
			expect(() => updateAppSettingsBodyValidation.parse({ egressCheckEnabled: "yes" })).toThrow();
		});
	});

	describe("updateAppSettingsBodyValidation secrets", () => {
		const SECRETS = [
			["pagespeedApiKey", "clearPagespeedApiKey"],
			["systemEmailPassword", "clearSystemEmailPassword"],
		] as const;

		it.each(SECRETS)("accepts %s alone", (field) => {
			expect(updateAppSettingsBodyValidation.parse({ [field]: "next-secret" })).toEqual({ [field]: "next-secret" });
		});

		it.each(SECRETS)("accepts an empty %s", (field) => {
			expect(updateAppSettingsBodyValidation.safeParse({ [field]: "" }).success).toBe(true);
		});

		it.each(SECRETS)("rejects %s as null", (field) => {
			const result = updateAppSettingsBodyValidation.safeParse({ [field]: null });

			expect(result.success).toBe(false);
			expect(result.error?.issues[0]?.path).toEqual([field]);
		});

		it.each(SECRETS)("accepts the clear flag for %s alone", (_field, clearField) => {
			expect(updateAppSettingsBodyValidation.parse({ [clearField]: true })).toEqual({ [clearField]: true });
		});

		it.each(SECRETS)("accepts the clear flag for %s with an empty or blank value", (field, clearField) => {
			for (const value of ["", "   "]) {
				expect(updateAppSettingsBodyValidation.safeParse({ [field]: value, [clearField]: true }).success).toBe(true);
			}
		});

		it.each(SECRETS)("accepts %s with its clear flag false", (field, clearField) => {
			expect(updateAppSettingsBodyValidation.safeParse({ [field]: "next-secret", [clearField]: false }).success).toBe(true);
		});

		it.each(SECRETS)("rejects %s sent with its clear flag", (field, clearField) => {
			const result = updateAppSettingsBodyValidation.safeParse({ [field]: "next-secret", [clearField]: true });

			expect(result.success).toBe(false);
			expect(result.error?.issues).toEqual([expect.objectContaining({ path: [clearField], message: `Send ${field} or ${clearField}, not both` })]);
		});

		it("rejects a non-boolean clear flag", () => {
			expect(updateAppSettingsBodyValidation.safeParse({ clearPagespeedApiKey: "yes" }).success).toBe(false);
		});

		it("accepts one secret replaced while the other is cleared", () => {
			const result = updateAppSettingsBodyValidation.safeParse({ pagespeedApiKey: "next-secret", clearSystemEmailPassword: true });

			expect(result.success).toBe(true);
		});

		it("reports both secrets when both are sent with their clear flags", () => {
			const result = updateAppSettingsBodyValidation.safeParse({
				pagespeedApiKey: "a",
				clearPagespeedApiKey: true,
				systemEmailPassword: "b",
				clearSystemEmailPassword: true,
			});

			expect(result.error?.issues.map((issue) => issue.path)).toEqual([["clearPagespeedApiKey"], ["clearSystemEmailPassword"]]);
		});

		it("still accepts null for a field that is not a secret", () => {
			expect(updateAppSettingsBodyValidation.parse({ systemEmailHost: null, systemEmailUser: null })).toEqual({
				systemEmailHost: null,
				systemEmailUser: null,
			});
		});

		it("drops a stored flag sent in the body", () => {
			const parsed = updateAppSettingsBodyValidation.parse({ checkTTL: 30, pagespeedKeySet: true, emailPasswordSet: true });

			expect(parsed).toEqual({ checkTTL: 30 });
		});
	});

	describe("updateAppSettingsBodyValidation mcpEnabled", () => {
		it.each([[true], [false]])("accepts %j", (mcpEnabled) => {
			expect(updateAppSettingsBodyValidation.parse({ mcpEnabled })).toEqual({ mcpEnabled });
		});

		it("is optional", () => {
			expect(updateAppSettingsBodyValidation.parse({ checkTTL: 30 })).toEqual({ checkTTL: 30 });
		});

		it.each([["true"], ["yes"], [1], [null]])("rejects %j", (mcpEnabled) => {
			const result = updateAppSettingsBodyValidation.safeParse({ mcpEnabled });

			expect(result.success).toBe(false);
			expect(result.error?.issues[0]?.path).toEqual(["mcpEnabled"]);
		});
	});

	describe("appSettingsResponseSchema", () => {
		it("carries the secret flags inside settings and not at the top level", () => {
			const settingsFields = Object.keys(appSettingsResponseSchema.shape.settings.shape);

			expect(settingsFields).toEqual(expect.arrayContaining(["pagespeedKeySet", "emailPasswordSet"]));
			expect(Object.keys(appSettingsResponseSchema.shape).sort()).toEqual(["globalProxy", "settings"]);
		});

		it("carries mcpEnabled inside settings and not at the top level", () => {
			expect(Object.keys(appSettingsResponseSchema.shape.settings.shape)).toContain("mcpEnabled");
			expect(Object.keys(appSettingsResponseSchema.shape)).not.toContain("mcpEnabled");
		});

		it("declares no secret in settings", () => {
			const settingsFields = Object.keys(appSettingsResponseSchema.shape.settings.shape);

			for (const field of ["pagespeedApiKey", "systemEmailPassword", "jwtSecret"]) {
				expect(settingsFields).not.toContain(field);
			}
		});
	});
});
