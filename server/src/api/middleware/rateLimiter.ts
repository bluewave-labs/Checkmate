import type { ErrorBody } from "@/api/routes/openapiHelpers.js";
import { Request } from "express";
import rateLimit, { ipKeyGenerator, type Options } from "express-rate-limit";
import { HEARTBEAT_CREATE_LIMIT_PER_HOUR } from "@/domain/heartbeat/heartbeat.type.js";
import { MS_PER_MINUTE, MS_PER_HOUR } from "@/utils/time.js";

export const heartbeatRateLimitKey = (req: Request): string => {
	const [, pingKey, slug] = req.path.split("/");
	return pingKey && slug ? `${pingKey}/${slug}` : ipKeyGenerator(req.ip ?? "", 64);
};

export const heartbeatCreateRateLimitKey = (req: Request): string => req.path.split("/")[1] || ipKeyGenerator(req.ip ?? "", 64);

export const tooManyRequests: Options["handler"] = (_req, res) => {
	const body: ErrorBody = { status: 429, msg: "Too many requests, please try again later." };
	res.status(body.status).json(body);
};

export const generalApiLimiter = (devMode: boolean) =>
	rateLimit({
		windowMs: MS_PER_MINUTE,
		limit: 600,
		standardHeaders: true,
		legacyHeaders: false,
		ipv6Subnet: 64,
		skip: () => devMode,
		handler: tooManyRequests,
	});

export const authApiLimiter = rateLimit({
	windowMs: MS_PER_MINUTE,
	limit: 15,
	standardHeaders: true,
	legacyHeaders: false,
	ipv6Subnet: 64,
	handler: tooManyRequests,
});

export const heartbeatApiLimiter = rateLimit({
	windowMs: MS_PER_MINUTE,
	limit: 60,
	standardHeaders: true,
	legacyHeaders: false,
	keyGenerator: heartbeatRateLimitKey,
	handler: tooManyRequests,
});

export const heartbeatCreateLimiter = rateLimit({
	windowMs: MS_PER_HOUR,
	limit: HEARTBEAT_CREATE_LIMIT_PER_HOUR,
	standardHeaders: true,
	legacyHeaders: false,
	keyGenerator: heartbeatCreateRateLimitKey,
	skip: (req) => req.query.create !== "true",
	handler: tooManyRequests,
});
