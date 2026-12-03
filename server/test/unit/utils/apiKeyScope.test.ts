import { describe, expect, it } from "@jest/globals";
import { apiKeyScopeSchema } from "../../../src/domain/api-keys/api-key.schema.ts";
import { formatApiKey, scopeAllows, toScope } from "../../../src/domain/api-keys/api-key.type.ts";

describe("toScope", () => {
	it("joins the resource and the action", () => {
		expect(toScope("monitors", "read")).toBe("monitors:read");
		expect(toScope("maintenance-window", "write")).toBe("maintenance-window:write");
	});
});

describe("scopeAllows", () => {
	it("allows a scope the key holds", () => {
		expect(scopeAllows(["monitors:read"], "monitors:read")).toBe(true);
	});

	it("allows any resource for a key holding every resource with that action", () => {
		expect(scopeAllows(["*:read"], "monitors:read")).toBe(true);
		expect(scopeAllows(["*:read"], "maintenance-window:read")).toBe(true);
	});

	it("does not allow write for a read-only key", () => {
		expect(scopeAllows(["*:read"], "monitors:write")).toBe(false);
	});

	it("allows both actions for a read and write key", () => {
		expect(scopeAllows(["*:read", "*:write"], "monitors:read")).toBe(true);
		expect(scopeAllows(["*:read", "*:write"], "monitors:write")).toBe(true);
	});

	it("does not allow another resource", () => {
		expect(scopeAllows(["monitors:read", "incidents:read"], "checks:read")).toBe(false);
	});

	it("does not allow the other action on the same resource", () => {
		expect(scopeAllows(["monitors:read"], "monitors:write")).toBe(false);
		expect(scopeAllows(["monitors:write"], "monitors:read")).toBe(false);
	});

	it("allows nothing for a key with no scopes", () => {
		expect(scopeAllows([], "monitors:read")).toBe(false);
	});

	it("does not treat a resource name that ends like another as a match", () => {
		expect(scopeAllows(["geo-checks:read"], "checks:read")).toBe(false);
	});
});

describe("formatApiKey", () => {
	it("joins the prefix, the key id and the secret", () => {
		expect(formatApiKey("abcdefghijkl", "secret")).toBe("ckm_abcdefghijkl_secret");
	});
});

describe("apiKeyScopeSchema", () => {
	it.each(["*:read", "*:write", "monitors:read", "maintenance-window:write", "geo-checks:read"])("accepts %s", (scope) => {
		expect(apiKeyScopeSchema.safeParse(scope).success).toBe(true);
	});

	it.each([
		["an unknown action", "monitors:delete"],
		["no action", "monitors"],
		["no resource", ":read"],
		["an uppercase resource", "Monitors:read"],
		["a wildcard action", "monitors:*"],
		["a partial wildcard", "mon*:read"],
		["two scopes in one string", "monitors:read,incidents:read"],
		["surrounding spaces", " monitors:read "],
		["an extra segment", "monitors:read:write"],
		["an empty string", ""],
	])("rejects %s", (_label, scope) => {
		expect(apiKeyScopeSchema.safeParse(scope).success).toBe(false);
	});
});
