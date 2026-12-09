import { RequestHandler } from "express";
import { Handler } from "@/api/controllers/controllerUtils.js";
import { updateAppSettingsBodyValidation } from "@/api/validation/settingsValidation.js";
import { sendTestEmailBodyValidation } from "@/api/validation/notificationValidation.js";
import { AppError, internalError } from "@/utils/AppError.js";
import { ISettingsService } from "@/domain/app-settings/app-settings.service.js";
import { IEmailService } from "@/service/emailService.js";
import { IProxiesService } from "@/domain/proxies/proxy.service.js";
import { Settings } from "@/domain/app-settings/app-settings.type.js";
import { appSettingsErrors } from "@/domain/app-settings/app-settings.errors.js";
import { IAppVersionService } from "@/domain/app-version/app-version.service.js";
import { ICheckService } from "@/domain/checks/check.service.js";

const SERVICE_NAME = "SettingsController";

export interface ISettingsController {
	getAppSettings: RequestHandler;
	getVersionInfo: RequestHandler;
	updateAppSettings: RequestHandler;
	sendTestEmail: RequestHandler;
}

class SettingsController implements ISettingsController {
	static SERVICE_NAME = SERVICE_NAME;

	private settingsService: ISettingsService;
	private emailService: IEmailService;
	private proxiesService: IProxiesService;
	private appVersionService: IAppVersionService;
	private checkService: ICheckService;

	constructor(
		settingsService: ISettingsService,
		emailService: IEmailService,
		proxiesService: IProxiesService,
		appVersionService: IAppVersionService,
		checkService: ICheckService
	) {
		this.settingsService = settingsService;
		this.emailService = emailService;
		this.proxiesService = proxiesService;
		this.appVersionService = appVersionService;
		this.checkService = checkService;
	}

	buildAppSettings = async (dbSettings: Settings) => {
		const sanitizedSettings: Record<string, unknown> = { ...dbSettings };
		delete sanitizedSettings.version;
		delete sanitizedSettings.jwtSecret;
		delete sanitizedSettings.telemetryInstanceId;
		const globalProxy =
			dbSettings.globalProxyEnabled && dbSettings.globalProxyId ? await this.proxiesService.getProxySummary(dbSettings.globalProxyId) : null;
		const returnSettings: Record<string, unknown | null> = {
			pagespeedKeySet: false,
			emailPasswordSet: false,
			mcpEnabled: this.settingsService.getSettings().mcpEnabled,
			globalProxy,
			settings: null,
		};

		if (typeof sanitizedSettings.pagespeedApiKey !== "undefined") {
			returnSettings.pagespeedKeySet = true;
			delete sanitizedSettings.pagespeedApiKey;
		}
		if (typeof sanitizedSettings.systemEmailPassword !== "undefined") {
			returnSettings.emailPasswordSet = true;
			delete sanitizedSettings.systemEmailPassword;
		}
		returnSettings.settings = sanitizedSettings;
		return returnSettings;
	};

	getAppSettings: Handler = async (req, res) => {
		const dbSettings = await this.settingsService.getDBSettings();
		const data = await this.buildAppSettings(dbSettings);
		res.json({ success: true, msg: "App settings fetched successfully", data });
	};

	getVersionInfo: Handler = async (req, res) => {
		const data = await this.appVersionService.getVersionInfo();
		res.json({ success: true, msg: "Got version info", data });
	};

	updateAppSettings: Handler = async (req, res) => {
		const validatedBody = updateAppSettingsBodyValidation.parse(req.body);
		if (validatedBody.globalProxyId) {
			const proxy = await this.proxiesService.getProxySummary(validatedBody.globalProxyId);
			if (!proxy) {
				throw new AppError(appSettingsErrors.proxyNotFound, { service: SERVICE_NAME });
			}
		}

		const updatedSettings = await this.settingsService.updateDbSettings(validatedBody);
		await this.checkService.applyRetention(updatedSettings.checkTTL, updatedSettings.rollupTTL);
		const data = await this.buildAppSettings(updatedSettings);
		res.json({ success: true, msg: "App settings updated successfully", data });
	};

	sendTestEmail: Handler = async (req, res) => {
		const { to, ...transportConfig } = sendTestEmailBodyValidation.parse(req.body);
		const subject = "This is a test email from Checkmate";
		const context = { testName: "Monitoring System" };

		const html = await this.emailService.buildEmail("testEmailTemplate", context);
		if (!html) {
			throw new AppError(internalError, { message: "Failed to build email template.", service: SERVICE_NAME });
		}
		let messageId: string;
		try {
			messageId = await this.emailService.sendEmail(to, subject, html, transportConfig);
		} catch (error: unknown) {
			if (error instanceof AppError) throw error;
			throw new AppError(internalError, { message: "Failed to send test email.", service: SERVICE_NAME });
		}

		res.json({ success: true, msg: "Test email sent successfully", data: { messageId } });
	};
}

export default SettingsController;
