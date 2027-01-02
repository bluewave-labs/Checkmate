import { describe, expect, it, jest } from "@jest/globals";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { createVerifyApiKey } from "../../../src/api/middleware/verifyApiKey.ts";
import { createVerifyJWT } from "../../../src/api/middleware/verifyJWT.ts";
import type { ApiKey } from "../../../src/domain/api-keys/api-key.type.ts";
import { AppError } from "../../../src/utils/AppError.ts";

const KEY = `ckm_abcdefghijkl_${"s".repeat(43)}`;

const makeApiKey = (overrides?: Partial<ApiKey>): ApiKey => ({
	id: "key-1",
	teamId: "team-1",
	createdBy: "user-1",
	name: "Home Assistant",
	keyId: "abcdefghijkl",
	role: "user",
	scopes: ["*:read"],
	createdAt: "2026-01-01T00:00:00.000Z",
	updatedAt: "2026-01-01T00:00:00.000Z",
	...overrides,
});

const setup = (stored: ApiKey | null = makeApiKey()) => {
	const authenticate = jest.fn(async (_key: string) => stored);
	const verifyJWT = jest.fn<RequestHandler>();
	const verify = createVerifyApiKey({ authenticate } as never, verifyJWT);
	const next = jest.fn<NextFunction>();
	const run = async (authorization: string | undefined, scope: `${string}:${"read" | "write"}` | null) => {
		const req = { headers: { authorization } } as Request;
		await verify(scope)(req, {} as Response, next);
		return req;
	};
	return { authenticate, verifyJWT, next, run };
};

describe("verifyApiKey", () => {
	it.each([["user"], ["admin"]] as const)("authenticates the key and continues with the key's own role, %s", async (role) => {
		const { authenticate, next, run } = setup(makeApiKey({ role }));

		const req = await run(`Bearer ${KEY}`, "monitors:read");

		expect(authenticate).toHaveBeenCalledWith(KEY);
		expect(next).toHaveBeenCalledWith();
		expect(req.apiKey?.id).toBe("key-1");
		expect(req.user).toEqual({ id: "user-1", teamId: "team-1", role: [role], email: "API key: Home Assistant" });
	});

	it.each([undefined, "Bearer eyJhbGciOiJIUzI1NiJ9.e30.x", "Basic abc", "ckm_without_bearer"])(
		"hands %s to the session middleware without looking for a key",
		async (authorization) => {
			const { authenticate, verifyJWT, next, run } = setup();

			const req = await run(authorization, "monitors:read");

			expect(verifyJWT).toHaveBeenCalledTimes(1);
			expect(authenticate).not.toHaveBeenCalled();
			expect(next).not.toHaveBeenCalled();
			expect(req.apiKey).toBeUndefined();
		}
	);

	it("answers 401 for a key that does not authenticate, and sets no user", async () => {
		const { next, run } = setup(null);

		const req = await run(`Bearer ${KEY}`, "monitors:read");

		const [error] = next.mock.calls[0] as [AppError];
		expect(error).toBeInstanceOf(AppError);
		expect(error.status).toBe(401);
		expect(req.user).toBeUndefined();
		expect(req.apiKey).toBeUndefined();
	});

	it("answers 403 naming the scope when the key lacks it, and sets no user", async () => {
		const { next, run } = setup(makeApiKey({ scopes: ["*:read"] }));

		const req = await run(`Bearer ${KEY}`, "monitors:write");

		const [error] = next.mock.calls[0] as [AppError];
		expect(error.status).toBe(403);
		expect(error.message).toContain("monitors:write");
		expect(req.user).toBeUndefined();
		expect(req.apiKey).toBeUndefined();
	});

	it("lets any key that authenticates through when the route needs no scope", async () => {
		const { next, run } = setup(makeApiKey({ scopes: ["incidents:read"] }));

		const req = await run(`Bearer ${KEY}`, null);

		expect(next).toHaveBeenCalledWith();
		expect(req.apiKey?.id).toBe("key-1");
	});

	it("still answers 401 for a key that does not authenticate when the route needs no scope", async () => {
		const { next, run } = setup(null);

		await run(`Bearer ${KEY}`, null);

		expect((next.mock.calls[0] as [AppError])[0].status).toBe(401);
	});

	it("passes an error from authentication on", async () => {
		const { authenticate, next, run } = setup();
		authenticate.mockRejectedValue(new Error("database down"));

		await run(`Bearer ${KEY}`, "monitors:read");

		expect(next).toHaveBeenCalledWith(expect.objectContaining({ message: "database down" }));
	});
});

describe("verifyJWT", () => {
	it("answers 403 for an API key without verifying it as a session token", () => {
		const getSettings = jest.fn(() => ({ jwtSecret: "secret" }));
		const verifyJWT = createVerifyJWT({ getSettings } as never, {} as never);
		const next = jest.fn<NextFunction>();
		const req = { headers: { authorization: `Bearer ${KEY}` } } as Request;

		verifyJWT(req, {} as Response, next);

		const [error] = next.mock.calls[0] as [AppError];
		expect(error.status).toBe(403);
		expect(getSettings).not.toHaveBeenCalled();
		expect(req.user).toBeUndefined();
	});
});
