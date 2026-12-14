import { describe, expect, it } from "@jest/globals";
import { z } from "zod";
import type { Handler } from "../../../src/api/controllers/controllerUtils.ts";
import { mcpAdapter, type McpRequestParts } from "../../../src/api/mcp/mcpAdapter.ts";
import { middlewareErrors } from "../../../src/api/middleware/middleware.errors.ts";
import type { AuthenticatedUser } from "../../../src/domain/users/user.type.ts";
import { AppError, internalError } from "../../../src/utils/AppError.ts";
import { createMockLogger } from "../../helpers/createMockLogger.ts";

const user: AuthenticatedUser = { id: "user-1", teamId: "team-1", role: ["admin"] };

const emptyParts: McpRequestParts = { params: {}, query: {}, body: {} };

const setup = () => ({ logger: createMockLogger() });

const textOf = (result: Awaited<ReturnType<typeof mcpAdapter>>) => {
	const [block] = result.content;
	if (block?.type !== "text") throw new Error("Expected a text block");
	return block.text;
};

describe("mcpAdapter", () => {
	it("returns the envelope's data as JSON text", async () => {
		const handler: Handler = async (_req, res) => {
			res.json({ success: true, msg: "ok", data: [{ id: "m1" }] });
		};

		const result = await mcpAdapter(handler, emptyParts, user, setup().logger as never);

		expect(result.isError).toBe(false);
		expect(JSON.parse(textOf(result))).toEqual([{ id: "m1" }]);
	});

	it("gives the handler each part of the request, and the user", async () => {
		const handler: Handler = async (req, res) => {
			res.json({ success: true, msg: "ok", data: { params: req.params, query: req.query, body: req.body, user: req.user } });
		};
		const parts = { params: { monitorId: "m1" }, query: { dateRange: "week" }, body: { name: "API" } };

		const result = await mcpAdapter(handler, parts, user, setup().logger as never);

		expect(JSON.parse(textOf(result))).toEqual({ ...parts, user });
	});

	it("returns the envelope's message when the handler sends no data", async () => {
		const handler: Handler = async (_req, res) => {
			res.json({ success: true, msg: "Thing deleted successfully" });
		};

		const result = await mcpAdapter(handler, emptyParts, user, setup().logger as never);

		expect(result.isError).toBe(false);
		expect(textOf(result)).toBe("Thing deleted successfully");
	});

	it("turns an envelope with success false into an error result with its message", async () => {
		const handler: Handler = async (_req, res) => {
			res.json({ success: false, msg: "Notification could not be sent" });
		};

		const result = await mcpAdapter(handler, emptyParts, user, setup().logger as never);

		expect(result.isError).toBe(true);
		expect(textOf(result)).toBe("Notification could not be sent");
	});

	it("turns an envelope with success false into an error result even when it carries data", async () => {
		const handler: Handler = async (_req, res) => {
			res.json({ success: false, msg: "Partly failed", data: { failed: 2 } });
		};

		const result = await mcpAdapter(handler, emptyParts, user, setup().logger as never);

		expect(result.isError).toBe(true);
		expect(textOf(result)).toBe("Partly failed");
	});

	it("does not log an envelope with success false", async () => {
		const { logger } = setup();
		const handler: Handler = async (_req, res) => {
			res.json({ success: false, msg: "Notification could not be sent" });
		};

		await mcpAdapter(handler, emptyParts, user, logger as never);

		expect(logger.error).not.toHaveBeenCalled();
	});

	it("returns null as JSON text when the handler sends null data", async () => {
		const handler: Handler = async (_req, res) => {
			res.json({ success: true, msg: "ok", data: null });
		};

		const result = await mcpAdapter(handler, emptyParts, user, setup().logger as never);

		expect(textOf(result)).toBe("null");
	});

	it("turns an AppError into an error result with its message", async () => {
		const handler: Handler = async () => {
			throw new AppError(middlewareErrors.forbidden, { message: "Monitor not found for this team" });
		};

		const result = await mcpAdapter(handler, emptyParts, user, setup().logger as never);

		expect(result.isError).toBe(true);
		expect(textOf(result)).toBe("Monitor not found for this team");
	});

	it("turns a ZodError into an error result", async () => {
		const handler: Handler = async (req) => {
			z.object({ monitorId: z.string() }).parse(req.params);
		};

		const result = await mcpAdapter(handler, emptyParts, user, setup().logger as never);

		expect(result.isError).toBe(true);
		expect(textOf(result)).toContain("monitorId");
	});

	it("hides the message of a server-side AppError and logs it", async () => {
		const { logger } = setup();
		const error = new AppError(internalError, { message: "redis://cache:6379 timed out" });
		const handler: Handler = async () => {
			throw error;
		};

		const result = await mcpAdapter(handler, emptyParts, user, logger as never);

		expect(result.isError).toBe(true);
		expect(textOf(result)).toBe("Internal server error");
		expect(logger.error).toHaveBeenCalledWith({ err: error }, "MCP tool failed");
	});

	it("hides the message of any other error and logs it", async () => {
		const { logger } = setup();
		const error = new Error("connection refused");
		const handler: Handler = async () => {
			throw error;
		};

		const result = await mcpAdapter(handler, emptyParts, user, logger as never);

		expect(result.isError).toBe(true);
		expect(textOf(result)).toBe("Internal server error");
		expect(logger.error).toHaveBeenCalledWith({ err: error }, "MCP tool failed");
	});

	it("does not log a client error", async () => {
		const { logger } = setup();
		const handler: Handler = async () => {
			throw new AppError(middlewareErrors.forbidden, { message: "Monitor not found for this team" });
		};

		await mcpAdapter(handler, emptyParts, user, logger as never);

		expect(logger.error).not.toHaveBeenCalled();
	});
});
