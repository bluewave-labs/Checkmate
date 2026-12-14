import type { NextFunction, Request, Response } from "express";
import { middlewareErrors } from "@/api/middleware/middleware.errors.js";
import type { ISettingsService } from "@/domain/app-settings/app-settings.service.js";
import { AppError } from "@/utils/AppError.js";

const SERVICE_NAME = "requireMcpEnabled";

export const createRequireMcpEnabled = (settingsService: ISettingsService) => {
	return async (_req: Request, _res: Response, next: NextFunction) => {
		try {
			const { mcpEnabled } = await settingsService.getCachedDBSettings();
			if (!mcpEnabled) throw new AppError(middlewareErrors.mcpDisabled, { service: SERVICE_NAME });
			next();
		} catch (error: unknown) {
			next(error);
		}
	};
};
