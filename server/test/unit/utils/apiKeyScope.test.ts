import { describe, expect, it } from "@jest/globals";
import { scopeAllows, toScope } from "../../../src/domain/api-keys/api-key.type.ts";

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
