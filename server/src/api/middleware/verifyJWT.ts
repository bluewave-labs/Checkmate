import { NextFunction, Request, Response } from "express";

import jwt from "jsonwebtoken";
import { AppError, internalError } from "@/utils/AppError.js";
import { middlewareErrors } from "@/api/middleware/middleware.errors.js";
import type { ISettingsService } from "@/domain/app-settings/app-settings.service.js";
import type { AuthenticatedUser } from "@/domain/users/user.type.js";
import type { IUsersRepository } from "@/domain/users/user.repository.interface.js";
import { API_KEY_PREFIX } from "@/domain/api-keys/api-key.type.js";

const SERVICE_NAME = "verifyJWT";
export const TOKEN_PREFIX = "Bearer ";

type TokenPayload = jwt.JwtPayload & { id: string };

const isTokenPayload = (payload: unknown): payload is TokenPayload => {
	return typeof payload === "object" && payload !== null && "id" in payload && typeof payload.id === "string";
};

const isIssuedBeforePasswordChange = (payload: TokenPayload, user: AuthenticatedUser): boolean => {
	if (!user.passwordChangedAt) return false;
	const changedAtSeconds = Math.floor(Date.parse(user.passwordChangedAt) / 1000);
	return payload.iat === undefined || payload.iat < changedAtSeconds;
};

export const createVerifyJWT = (settingsService: ISettingsService, usersRepository: IUsersRepository) => {
	return (req: Request, res: Response, next: NextFunction) => {
		const token = req.headers["authorization"];
		// Make sure a token is provided
		if (!token) {
			const error = new AppError(middlewareErrors.unauthenticated, { message: "No token provided", service: SERVICE_NAME });
			next(error);
			return;
		}
		// Make sure it is properly formatted
		if (!token.startsWith(TOKEN_PREFIX)) {
			const error = new AppError(middlewareErrors.unauthenticated, { message: "Invalid token format", service: SERVICE_NAME });
			next(error);
			return;
		}

		const parsedToken = token.slice(TOKEN_PREFIX.length, token.length);

		// Check and see if this is an API key, reject if it is
		if (parsedToken.startsWith(API_KEY_PREFIX)) {
			next(new AppError(middlewareErrors.forbidden, { message: "API keys cannot be used on this endpoint", service: SERVICE_NAME }));
			return;
		}

		// Verify the token's authenticity
		const { jwtSecret } = settingsService.getSettings();
		if (!jwtSecret) {
			const error = new AppError(internalError, { message: "JWT secret not configured", service: SERVICE_NAME });
			next(error);
			return;
		}
		jwt.verify(parsedToken, jwtSecret, async (err: jwt.VerifyErrors | null, decoded: jwt.JwtPayload | string | undefined) => {
			if (err) {
				const error = new AppError(middlewareErrors.unauthenticated, {
					message: err instanceof Error ? err.message : "Failed to authenticate token",
					service: SERVICE_NAME,
					details: err instanceof Error ? { error: err } : undefined,
				});
				next(error);
				return;
			} else if (isTokenPayload(decoded)) {
				try {
					const user = await usersRepository.findAuthenticatedUser(decoded.id);
					if (!user || isIssuedBeforePasswordChange(decoded, user)) {
						next(new AppError(middlewareErrors.unauthenticated, { message: "Token is no longer valid", service: SERVICE_NAME }));
						return;
					}
					const { passwordChangedAt: _passwordChangedAt, ...authenticatedUser } = user;
					req.user = authenticatedUser;
					next();
				} catch (error: unknown) {
					next(error);
				}
			} else {
				next(new AppError(middlewareErrors.unauthenticated, { message: "Invalid token payload", service: SERVICE_NAME }));
			}
		});
	};
};
