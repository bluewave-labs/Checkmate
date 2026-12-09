import type { NextFunction, Request, Response } from "express";
import { AppError } from "@/utils/AppError.js";
import { middlewareErrors } from "@/api/middleware/middleware.errors.js";
import { KEY_TOKEN_PREFIX } from "@/api/middleware/verifyApiKey.js";
import { TOKEN_PREFIX } from "@/api/middleware/verifyJWT.js";
import type { IApiKeysService } from "@/domain/api-keys/api-key.service.js";
import { toApiKeyUser } from "@/domain/api-keys/api-key.type.js";

const SERVICE_NAME = "verifyMcpApiKey";

export const createVerifyMcpApiKey = (apiKeysService: IApiKeysService) => {
	return async (req: Request, _res: Response, next: NextFunction) => {
		try {
			const token = req.headers["authorization"];
			if (!token?.startsWith(KEY_TOKEN_PREFIX)) {
				throw new AppError(middlewareErrors.unauthenticated, { message: "An API key is required", service: SERVICE_NAME });
			}

			const apiKey = await apiKeysService.authenticate(token.slice(TOKEN_PREFIX.length));
			if (!apiKey) throw new AppError(middlewareErrors.unauthenticated, { message: "Invalid API key", service: SERVICE_NAME });

			const user = toApiKeyUser(apiKey);
			req.apiKey = apiKey;
			req.user = user;
			req.auth = { token: apiKey.keyId, clientId: apiKey.id, scopes: apiKey.scopes, extra: { user } };
			next();
		} catch (error: unknown) {
			next(error);
		}
	};
};
