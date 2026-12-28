import { settingsSchema } from "@/domain/app-settings/app-settings.schema.js";
import { CHECK_TTL_SENTINEL } from "@/domain/checks/check.type.js";
import { MAX_EGRESS_TARGETS } from "@/domain/egress/egress.type.js";
import { proxySummarySchema } from "@/domain/proxies/proxy.schema.js";
import { parseEgressTarget } from "@/utils/egressTarget.js";
import { z } from "zod";
import { refineSecretClear } from "./shared.js";

// A reliability target is a bare host/IP (ICMP ping), host:port (TCP connect) or an http(s) URL.
// Parsed with the same function the probe uses, so nothing the validator accepts can fail to probe.
const egressTargetValidation = z
	.string()
	.trim()
	.min(1)
	.max(253)
	.refine((target) => parseEgressTarget(target) !== null, {
		error: (issue) => `"${String(issue.input)}" is not a hostname or IP address, host:port, or http(s) URL`,
	});

//****************************************
// Settings Validations
//****************************************

export const updateAppSettingsBodyValidation = z
	.object({
		checkTTL: z.number().int().min(1).max(CHECK_TTL_SENTINEL).optional(),
		rollupTTL: z.number().int().min(1).max(CHECK_TTL_SENTINEL).optional(),
		pagespeedApiKey: z.string().optional(),
		clearPagespeedApiKey: z.boolean().optional(),
		language: z.string().optional(),
		timezone: z.string().optional(),
		showURL: z.boolean().optional(),
		globalThresholds: z
			.object({
				cpu: z.number().min(1).max(100).optional(),
				memory: z.number().min(1).max(100).optional(),
				disk: z.number().min(1).max(100).optional(),
				temperature: z.number().min(1).max(150).optional(),
			})
			.optional(),
		globalProxyEnabled: z.boolean().optional(),
		globalProxyId: z.string().nullable().optional(),

		egressCheckEnabled: z.boolean().optional(),
		egressCheckTargets: z.array(egressTargetValidation).max(MAX_EGRESS_TARGETS).optional(), // empty list falls back to DEFAULT_EGRESS_TARGETS
		mcpEnabled: z.boolean().optional(),
	})
	.strip()
	.superRefine((body, ctx) => {
		if (body.globalProxyEnabled === true && !body.globalProxyId) {
			ctx.addIssue({
				code: "custom",
				path: ["globalProxyId"],
				message: "A proxy must be selected to enable the global proxy",
			});
		}
	})
	.superRefine(refineSecretClear("pagespeedApiKey", "clearPagespeedApiKey"));

export const updateEmailSettingsBodyValidation = z
	.object({
		systemEmailPort: z.number().nullable().optional(),
		systemEmailHost: z.string().nullable().optional(),
		systemEmailAddress: z.string().nullable().optional(),
		systemEmailDisplayName: z
			.string()
			.max(100)
			.transform((val) => (val.trim() === "" ? null : val.trim()))
			.nullable()
			.optional(),
		systemEmailPassword: z.string().optional(),
		clearSystemEmailPassword: z.boolean().optional(),
		systemEmailUser: z.string().nullable().optional(),
		systemEmailConnectionHost: z.string().nullable().optional(),
		systemEmailTLSServername: z.string().nullable().optional(),

		systemEmailSecure: z.boolean().optional(),
		systemEmailPool: z.boolean().optional(),
		systemEmailIgnoreTLS: z.boolean().optional(),
		systemEmailRequireTLS: z.boolean().optional(),
		systemEmailRejectUnauthorized: z.boolean().optional(),
	})
	.strip()
	.superRefine(refineSecretClear("systemEmailPassword", "clearSystemEmailPassword"));

export const testEmailResponseSchema = z.object({ messageId: z.string() });

export const appSettingsResponseSchema = z
	.object({
		globalProxy: proxySummarySchema.nullable(),
		settings: settingsSchema.omit({
			version: true,
			jwtSecret: true,
			pagespeedApiKey: true,
			systemEmailPassword: true,
			telemetryInstanceId: true,
		}),
	})
	.meta({ id: "AppSettings" });
