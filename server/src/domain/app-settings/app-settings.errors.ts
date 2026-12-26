import type { ErrorDefinition } from "@/utils/AppError.js";

export const appSettingsErrors = {
	proxyNotFound: { status: 422, description: "Referenced proxy does not exist" },
	emailSettingsSuperadminOnly: { status: 403, description: "Only a superadmin can change the email settings" },
	rollupTTLBelowCheckTTL: { status: 422, description: "Summary retention cannot be shorter than check retention" },
} satisfies Record<string, ErrorDefinition>;
