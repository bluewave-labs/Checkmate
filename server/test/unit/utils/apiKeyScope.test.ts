import { describe, expect, it } from "@jest/globals";
import { apiKeyScopeSchema } from "../../../src/domain/api-keys/api-key.schema.ts";
import {
	ApiKeyRoles,
	formatApiKey,
	parseApiKey,
	scopeAllows,
	toApiKeyRole,
	toApiKeyUser,
	toScope,
	type ApiKey,
} from "../../../src/domain/api-keys/api-key.type.ts";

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

	it("does not allow write for a key that holds only read on the resource", () => {
		expect(scopeAllows(["monitors:read"], "monitors:write")).toBe(false);
	});

	it("allows read for a key that holds write on the resource", () => {
		expect(scopeAllows(["monitors:write"], "monitors:read")).toBe(true);
		expect(scopeAllows(["maintenance-window:write"], "maintenance-window:read")).toBe(true);
	});

	it("allows every read and every write for a key holding write on every resource", () => {
		expect(scopeAllows(["*:write"], "monitors:read")).toBe(true);
		expect(scopeAllows(["*:write"], "incidents:write")).toBe(true);
	});

	it("does not let write on one resource reach another resource", () => {
		expect(scopeAllows(["monitors:write"], "incidents:read")).toBe(false);
		expect(scopeAllows(["monitors:write"], "incidents:write")).toBe(false);
	});

	it.each([
		["monitors:read", "monitors:read", true],
		["monitors:read", "monitors:write", false],
		["monitors:read", "incidents:read", false],
		["monitors:write", "monitors:read", true],
		["monitors:write", "monitors:write", true],
		["monitors:write", "incidents:read", false],
		["*:read", "monitors:read", true],
		["*:read", "monitors:write", false],
		["*:read", "incidents:read", true],
		["*:write", "monitors:read", true],
		["*:write", "monitors:write", true],
		["*:write", "incidents:read", true],
	] as const)("a key holding %s asked for %s is allowed: %j", (granted, required, expected) => {
		expect(scopeAllows([granted], required)).toBe(expected);
	});

	it("allows nothing for a key with no scopes", () => {
		expect(scopeAllows([], "monitors:read")).toBe(false);
		expect(scopeAllows([], "monitors:write")).toBe(false);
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

describe("parseApiKey", () => {
	const keyId = "abcdefghijkl";
	const secret = "s".repeat(43);

	it("reads back what formatApiKey wrote", () => {
		expect(parseApiKey(formatApiKey(keyId, secret))).toEqual({ keyId, secret });
	});

	it("reads the key id by position when both parts contain underscores", () => {
		expect(parseApiKey(formatApiKey("ab_cd_ef_gh_", "_x_y_"))).toEqual({ keyId: "ab_cd_ef_gh_", secret: "_x_y_" });
	});

	it.each([
		["no prefix", `${keyId}_${secret}`],
		["another prefix", `sk_${keyId}_${secret}`],
		["only the prefix", "ckm_"],
		["a short key id", `ckm_abc_${secret}`],
		["no separator after the key id", `ckm_${keyId}x${secret}`],
		["no secret", `ckm_${keyId}_`],
		["an empty string", ""],
	])("returns null for %s", (_label, key) => {
		expect(parseApiKey(key)).toBeNull();
	});
});

describe("ApiKeyRoles", () => {
	it("holds user and admin and nothing else", () => {
		expect([...ApiKeyRoles]).toEqual(["user", "admin"]);
	});
});

describe("toApiKeyRole", () => {
	it.each([[["*:read"]], [["monitors:read", "incidents:read"]], [[]]])("gives user for %j", (scopes) => {
		expect(toApiKeyRole(scopes)).toBe("user");
	});

	it.each([[["*:write"]], [["*:read", "*:write"]], [["incidents:write"]], [["monitors:read", "incidents:write"]]])("gives admin for %j", (scopes) => {
		expect(toApiKeyRole(scopes)).toBe("admin");
	});

	it("does not take a resource named write for a write scope", () => {
		expect(toApiKeyRole(["write:read"])).toBe("user");
	});
});

describe("toApiKeyUser", () => {
	const apiKey: ApiKey = {
		id: "key-1",
		teamId: "team-1",
		createdBy: "user-1",
		name: "Home Assistant",
		keyId: "abcdefghijkl",
		role: "user",
		scopes: ["*:read"],
		createdAt: "2026-01-01T00:00:00.000Z",
		updatedAt: "2026-01-01T00:00:00.000Z",
	};

	it.each([["user"], ["admin"]] as const)("acts with the key's own role, %s", (role) => {
		expect(toApiKeyUser({ ...apiKey, role })).toEqual({ id: "user-1", teamId: "team-1", role: [role], email: "API key: Home Assistant" });
	});
});
