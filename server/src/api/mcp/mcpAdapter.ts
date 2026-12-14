import type { Request, Response } from "express";
import type { CallToolResult } from "@modelcontextprotocol/server";
import { ZodError } from "zod";
import type { ApiEnvelope, Handler } from "@/api/controllers/controllerUtils.js";
import type { AuthenticatedUser } from "@/domain/users/user.type.js";
import { AppError } from "@/utils/AppError.js";
import type { ILogger } from "@/utils/logger/logger.js";

const INTERNAL_ERROR_MESSAGE = "Internal server error";

const textResult = (text: string, isError = false): CallToolResult => ({ content: [{ type: "text", text }], isError });

// This adapter's purpose is to allow MCP to call controllers directly.
// They currently all take a request and a response, so we need to mock those here to allow them to talk

export type McpRequestParts = { params: Record<string, unknown>; query: Record<string, unknown>; body: Record<string, unknown> };

export const mcpAdapter = async (handler: Handler, parts: McpRequestParts, user: AuthenticatedUser, logger: ILogger): Promise<CallToolResult> => {
	const captured: { envelope?: ApiEnvelope } = {};
	const req = { ...parts, user } as unknown as Request; // fake request

	const res = {
		json: (envelope: ApiEnvelope) => {
			captured.envelope = envelope;
		},
	} as unknown as Response<ApiEnvelope>; // Fake response

	try {
		await handler(req, res);
	} catch (error: unknown) {
		if (error instanceof ZodError) return textResult(error.message, true);
		if (error instanceof AppError && error.status < 500) return textResult(error.message, true);
		logger.error({ err: error }, "MCP tool failed");
		return textResult(INTERNAL_ERROR_MESSAGE, true);
	}

	const envelope = captured.envelope;
	if (envelope && envelope.success === false) return textResult(envelope.msg, true);
	if (envelope && envelope.data === undefined) return textResult(envelope.msg);
	return textResult(JSON.stringify(envelope?.data ?? null));
};
