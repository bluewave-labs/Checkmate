import { NextFunction, Request, Response } from "express";

import jwt from "jsonwebtoken";
import { AppError, internalError } from "@/utils/AppError.js";
import { middlewareErrors } from "@/api/middleware/middleware.errors.js";
import type { ISettingsService } from "@/domain/app-settings/app-settings.service.js";
import type { SessionUser } from "@/domain/users/user.type.js";
import type { IUsersRepository } from "@/domain/users/user.repository.interface.js";
import { API_KEY_PREFIX } from "@/domain/api-keys/api-key.type.js";

const SERVICE_NAME = "verifyJWT";
export const TOKEN_PREFIX = "Bearer ";

type SessionPayload = jwt.JwtPayload & { id: string };

const isSessionPayload = (payload: unknown): payload is SessionPayload => {
	return typeof payload === "object" && payload !== null && "id" in payload && typeof payload.id === "string";
};

const isIssuedBeforePasswordChange = (payload: SessionPayload, user: SessionUser): boolean => {
	if (!user.passwordChangedAt) return false;
	const changedAtSeconds = Math.floor(Date.parse(user.passwordChangedAt) / 1000);
	return payload.iat === undefined || payload.iat < changedAtSeconds;
};

const verifyToken = (token: string, jwtSecret: string): SessionPayload => {
	let decoded: jwt.JwtPayload | string;
	try {
		decoded = jwt.verify(token, jwtSecret);
	} catch (error: unknown) {
		throw new AppError(middlewareErrors.unauthenticated, {
			message: error instanceof Error ? error.message : "Failed to authenticate token",
			service: SERVICE_NAME,
			details: error instanceof Error ? { error } : undefined,
		});
	}
	if (!isSessionPayload(decoded)) {
		throw new AppError(middlewareErrors.unauthenticated, { message: "Invalid token payload", service: SERVICE_NAME });
	}
	return decoded;
};

export const createVerifyJWT = (settingsService: ISettingsService, usersRepository: IUsersRepository) => {
	return async (req: Request, res: Response, next: NextFunction) => {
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
		try {
			const payload = verifyToken(parsedToken, jwtSecret);
			const user = await usersRepository.findSessionUser(payload.id);
			if (!user || isIssuedBeforePasswordChange(payload, user)) {
				throw new AppError(middlewareErrors.unauthenticated, { message: "Session is no longer valid", service: SERVICE_NAME });
			}
			const { passwordChangedAt: _passwordChangedAt, ...sessionUser } = user;
			req.user = sessionUser;
			next();
		} catch (error: unknown) {
			next(error);
		}
	};
};
