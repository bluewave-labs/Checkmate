import type { NextFunction, Request, RequestHandler, Response } from "express";
import { AppError } from "@/utils/AppError.js";
import { middlewareErrors } from "@/api/middleware/middleware.errors.js";
import type { IApiKeysService } from "@/domain/api-keys/api-key.service.js";
import { API_KEY_PREFIX, API_KEY_ROLE, scopeAllows, type ApiKeyScope } from "@/domain/api-keys/api-key.type.js";
import { TOKEN_PREFIX } from "@/api/middleware/verifyJWT.js";

const SERVICE_NAME = "verifyApiKey";
const KEY_TOKEN_PREFIX = `${TOKEN_PREFIX}${API_KEY_PREFIX}`;

export const createVerifyApiKey = (apiKeysService: IApiKeysService, verifyJWT: RequestHandler) => {
	return (scope: ApiKeyScope | null) => async (req: Request, res: Response, next: NextFunction) => {
		try {
			const token = req.headers["authorization"];
			if (!token?.startsWith(KEY_TOKEN_PREFIX)) {
				verifyJWT(req, res, next);
				return;
			}

			const apiKey = await apiKeysService.authenticate(token.slice(TOKEN_PREFIX.length));
			if (!apiKey) throw new AppError(middlewareErrors.unauthenticated, { message: "Invalid API key", service: SERVICE_NAME });

			if (scope && !scopeAllows(apiKey.scopes, scope)) {
				throw new AppError(middlewareErrors.forbidden, { message: `This API key does not have the ${scope} scope`, service: SERVICE_NAME });
			}

			req.apiKey = apiKey;
			req.user = { id: apiKey.createdBy, teamId: apiKey.teamId, role: [API_KEY_ROLE], email: `API key: ${apiKey.name}` };
			next();
		} catch (error: unknown) {
			next(error);
		}
	};
};
