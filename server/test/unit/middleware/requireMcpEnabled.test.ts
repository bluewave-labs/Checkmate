import { describe, expect, it, jest } from "@jest/globals";
import type { NextFunction, Request, Response } from "express";
import { createRequireMcpEnabled } from "../../../src/api/middleware/requireMcpEnabled.ts";
import { AppError } from "../../../src/utils/AppError.ts";

const setup = (mcpEnabled: boolean) => {
	const getCachedDBSettings = jest.fn(async () => ({ mcpEnabled }));
	const getDBSettings = jest.fn(async () => ({ mcpEnabled }));
	const requireMcpEnabled = createRequireMcpEnabled({ getCachedDBSettings, getDBSettings } as never);
	const next = jest.fn<NextFunction>();
	const run = () => requireMcpEnabled({} as Request, {} as Response, next);
	return { run, next, getCachedDBSettings, getDBSettings };
};

describe("requireMcpEnabled", () => {
	it("lets the request through when the setting is on", async () => {
		const { run, next } = setup(true);

		await run();

		expect(next).toHaveBeenCalledTimes(1);
		expect(next).toHaveBeenCalledWith();
	});

	it("answers 404 when the setting is off", async () => {
		const { run, next } = setup(false);

		await run();

		const [error] = next.mock.calls[0] as [AppError];
		expect(error).toBeInstanceOf(AppError);
		expect(error.status).toBe(404);
		expect(error.message).toBe("The MCP server is turned off");
	});

	it("reads the cached settings, not a fresh read on every request", async () => {
		const { run, getCachedDBSettings, getDBSettings } = setup(true);

		await run();
		await run();

		expect(getCachedDBSettings).toHaveBeenCalledTimes(2);
		expect(getDBSettings).not.toHaveBeenCalled();
	});

	it("passes on an error from the settings service", async () => {
		const failure = new Error("db down");
		const requireMcpEnabled = createRequireMcpEnabled({ getCachedDBSettings: jest.fn(async () => Promise.reject(failure)) } as never);
		const next = jest.fn<NextFunction>();

		await requireMcpEnabled({} as Request, {} as Response, next);

		expect(next).toHaveBeenCalledWith(failure);
	});
});
