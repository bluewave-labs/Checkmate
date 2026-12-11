import { describe, expect, it } from "@jest/globals";
import { createProxyBodyValidation, editProxyBodyValidation } from "../../../src/api/validation/proxyValidation.ts";
import { proxyResponseSchema, proxySchema } from "../../../src/domain/proxies/proxy.schema.ts";

const validBody = {
	name: "Egress proxy",
	protocol: "http" as const,
	host: "proxy.internal",
	port: 3128,
};

describe("proxyValidation", () => {
	describe("createProxyBodyValidation", () => {
		it("accepts a minimal valid body", () => {
			const parsed = createProxyBodyValidation.parse(validBody);

			expect(parsed).toEqual(validBody);
		});

		it("accepts optional credentials", () => {
			const parsed = createProxyBodyValidation.parse({ ...validBody, username: "user", password: "secret" });

			expect(parsed.username).toBe("user");
			expect(parsed.password).toBe("secret");
		});

		it("rejects an empty name", () => {
			expect(() => createProxyBodyValidation.parse({ ...validBody, name: "" })).toThrow();
		});

		it("rejects an empty host", () => {
			expect(() => createProxyBodyValidation.parse({ ...validBody, host: "" })).toThrow();
		});

		it("rejects a protocol outside the tuple", () => {
			expect(() => createProxyBodyValidation.parse({ ...validBody, protocol: "socks5" })).toThrow();
		});

		it("accepts the port boundaries", () => {
			expect(createProxyBodyValidation.parse({ ...validBody, port: 1 }).port).toBe(1);
			expect(createProxyBodyValidation.parse({ ...validBody, port: 65535 }).port).toBe(65535);
		});

		it("rejects out-of-range and non-integer ports", () => {
			for (const port of [0, -1, 65536, 3128.5, "3128"]) {
				expect(() => createProxyBodyValidation.parse({ ...validBody, port })).toThrow();
			}
		});
	});

	describe("editProxyBodyValidation", () => {
		it("accepts the create shape without clear flags", () => {
			const parsed = editProxyBodyValidation.parse(validBody);

			expect(parsed.clearPassword).toBeUndefined();
			expect(parsed.clearUsername).toBeUndefined();
		});

		it("accepts clearPassword and clearUsername", () => {
			const parsed = editProxyBodyValidation.parse({ ...validBody, clearPassword: true, clearUsername: true });

			expect(parsed.clearPassword).toBe(true);
			expect(parsed.clearUsername).toBe(true);
		});

		it("rejects non-boolean clear flags", () => {
			expect(() => editProxyBodyValidation.parse({ ...validBody, clearPassword: "yes" })).toThrow();
		});

		it("accepts a password without clearPassword", () => {
			const parsed = editProxyBodyValidation.parse({ ...validBody, password: "next" });

			expect(parsed.password).toBe("next");
		});

		it("accepts clearPassword with an empty or blank password", () => {
			for (const password of ["", "   "]) {
				expect(() => editProxyBodyValidation.parse({ ...validBody, password, clearPassword: true })).not.toThrow();
			}
		});

		it("accepts a password with clearPassword false", () => {
			expect(() => editProxyBodyValidation.parse({ ...validBody, password: "next", clearPassword: false })).not.toThrow();
		});

		it("rejects a password sent with clearPassword", () => {
			const result = editProxyBodyValidation.safeParse({ ...validBody, password: "next", clearPassword: true });

			expect(result.success).toBe(false);
			expect(result.error?.issues).toEqual([
				expect.objectContaining({ path: ["clearPassword"], message: "Send password or clearPassword, not both" }),
			]);
		});

		it("accepts a username sent with clearUsername", () => {
			expect(() => editProxyBodyValidation.parse({ ...validBody, username: "user", clearUsername: true })).not.toThrow();
		});

		it("keeps its fields readable as an object schema", () => {
			expect(Object.keys(editProxyBodyValidation.shape)).toEqual(expect.arrayContaining(["name", "password", "clearPassword", "clearUsername"]));
		});
	});

	describe("proxyResponseSchema", () => {
		const validResponse = {
			id: "proxy-1",
			teamId: "team-1",
			name: "Egress proxy",
			protocol: "http",
			host: "proxy.internal",
			port: 3128,
			passwordSet: false,
			createdAt: "2026-01-01T00:00:00Z",
			updatedAt: "2026-01-01T00:00:00Z",
		};

		it("accepts a masked proxy", () => {
			expect(() => proxyResponseSchema.parse(validResponse)).not.toThrow();
		});

		it("requires passwordSet", () => {
			const { passwordSet: _passwordSet, ...withoutFlag } = validResponse;

			expect(() => proxyResponseSchema.parse(withoutFlag)).toThrow();
		});

		it("is the entity schema without the password", () => {
			const entityFields = Object.keys(proxySchema.shape).filter((field) => field !== "password");

			expect(Object.keys(proxyResponseSchema.shape)).toEqual(entityFields);
		});

		it("does not declare a password field", () => {
			expect(Object.keys(proxyResponseSchema.shape)).not.toContain("password");
		});
	});

	describe("proxySchema", () => {
		const validProxy = {
			id: "proxy-1",
			teamId: "team-1",
			name: "Egress proxy",
			protocol: "http",
			host: "proxy.internal",
			port: 3128,
			passwordSet: true,
			createdAt: "2026-01-01T00:00:00Z",
			updatedAt: "2026-01-01T00:00:00Z",
		};

		it("accepts a proxy without a password", () => {
			expect(() => proxySchema.parse(validProxy)).not.toThrow();
		});

		it("requires passwordSet", () => {
			const { passwordSet: _passwordSet, ...withoutFlag } = validProxy;

			expect(() => proxySchema.parse(withoutFlag)).toThrow();
		});
	});
});
