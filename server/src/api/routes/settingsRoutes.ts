import { ISettingsController } from "@/api/controllers/settingsController.js";
import { RouteTable } from "@/api/routes/defineRoutes.js";
import {
	appSettingsResponseSchema,
	testEmailResponseSchema,
	updateAppSettingsBodyValidation,
	updateEmailSettingsBodyValidation,
} from "@/api/validation/settingsValidation.js";
import { sendTestEmailBodyValidation } from "@/api/validation/notificationValidation.js";
import { appVersionInfoSchema } from "@/domain/app-version/app-version.schema.js";
import { appSettingsErrors } from "@/domain/app-settings/app-settings.errors.js";
import { emailErrors } from "@/service/email.errors.js";

export const settingsRoutes: RouteTable<ISettingsController> = {
	prefix: "/settings",
	tag: "settings",
	auth: "jwt",
	routes: [
		{
			method: "get",
			path: "/",
			handler: "getAppSettings",
			summary: "Get application settings",
			response: appSettingsResponseSchema,
		},
		{
			method: "get",
			path: "/version",
			handler: "getVersionInfo",
			summary: "Get the latest published release and whether an update is available",
			response: appVersionInfoSchema,
		},
		{
			method: "patch",
			path: "/",
			handler: "updateAppSettings",
			summary: "Update application settings (admin/superadmin)",
			errors: [appSettingsErrors.proxyNotFound, appSettingsErrors.rollupTTLBelowCheckTTL],
			roles: ["admin", "superadmin"],
			body: updateAppSettingsBodyValidation,
			response: appSettingsResponseSchema,
		},
		{
			method: "patch",
			path: "/email",
			handler: "updateEmailSettings",
			summary: "Update the email settings (superadmin)",
			roles: ["superadmin"],
			body: updateEmailSettingsBodyValidation,
			response: appSettingsResponseSchema,
		},
		{
			method: "post",
			path: "/test-email",
			handler: "sendTestEmail",
			summary: "Send a test email using current SMTP settings (superadmin)",
			errors: [emailErrors.notConfigured, emailErrors.sendFailed],
			roles: ["superadmin"],
			body: sendTestEmailBodyValidation,
			response: testEmailResponseSchema,
		},
	],
};
