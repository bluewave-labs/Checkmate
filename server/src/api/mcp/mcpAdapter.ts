import type { Request, Response } from "express";
import type { CallToolResult } from "@modelcontextprotocol/server";
import { ZodError } from "zod";
import type { ApiEnvelope, Handler } from "@/api/controllers/controllerUtils.js";
import type { AuthenticatedUser } from "@/domain/users/user.type.js";
import { AppError } from "@/utils/AppError.js";

const textResult = (text: string, isError = false): CallToolResult => ({ content: [{ type: "text", text }], isError });

// This adapter's purpose is to allow MCP to call controllers directly.
// They currently all take a request and a response, so we need to mock those here to allow them to talk

export const mcpAdapter = async (handler: Handler, input: Record<string, unknown>, user: AuthenticatedUser): Promise<CallToolResult> => {
	const captured: { envelope?: ApiEnvelope } = {};
	const req = { params: input, query: input, user } as unknown as Request; // fake request

	const res = {
		json: (envelope: ApiEnvelope) => {
			captured.envelope = envelope;
		},
	} as unknown as Response<ApiEnvelope>; // Fake response

	try {
		await handler(req, res);
	} catch (error: unknown) {
		if (error instanceof AppError || error instanceof ZodError) return textResult(error.message, true);
		throw error;
	}

	return textResult(JSON.stringify(captured.envelope?.data ?? null));
};
