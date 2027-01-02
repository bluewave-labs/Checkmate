import { fileURLToPath } from "url";
import { EmailTransportConfig } from "@/domain/app-settings/app-settings.type.js";
import { ISettingsService } from "@/domain/app-settings/app-settings.service.js";
import { ILogger } from "@/utils/logger/logger.js";
import { AppError } from "@/utils/AppError.js";
import { emailErrors } from "@/service/email.errors.js";
import fs from "node:fs";
import path from "node:path";
import nodemailer from "nodemailer";
import mjml2html from "mjml";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SERVICE_NAME = "EmailService";

const SMTP_FAILURE_REASONS: Record<string, string> = {
	EAUTH: "rejected the login. Check the user name and password",
	ENOAUTH: "requires a login. Set the user name and password",
	EDNS: "could not be resolved. Check the host name",
	ECONNECTION: "refused the connection. Check the host and port",
	ESOCKET: "refused the connection. Check the host and port",
	ETIMEDOUT: "did not respond. Check the port and the secure setting",
	ETLS: "failed the TLS handshake. Check the secure and TLS settings",
	EPROTOCOL: "sent an invalid response. Check the port and the secure setting",
};

const describeSmtpFailure = (error: unknown, host: string, port: number): string => {
	const code = typeof error === "object" && error !== null && "code" in error ? String((error as { code: unknown }).code) : undefined;
	const reason = (code !== undefined && SMTP_FAILURE_REASONS[code]) || "failed verification";
	return `SMTP host ${host}:${port} ${reason}.`;
};
type MjmlFn = typeof mjml2html;
type FileSystem = typeof fs;
type PathModule = typeof path;
type Mailer = typeof nodemailer;
type TemplateCompiler = (template: string) => (context: Record<string, unknown>) => string;

export interface IEmailService {
	init(): void;
	buildEmail(template: string, context: Record<string, unknown>): Promise<string | undefined>;
	sendEmail(to: string, subject: string, html: string, transportConfig?: EmailTransportConfig): Promise<string>;
	assertConfigured(): Promise<void>;
}

export class EmailService implements IEmailService {
	static SERVICE_NAME = SERVICE_NAME;

	private settingsService: ISettingsService;
	private fs: FileSystem;
	private path: PathModule;
	private compile: TemplateCompiler;
	private mjml2html: MjmlFn;
	private nodemailer: Mailer;
	private logger: ILogger;
	private transporter: ReturnType<typeof import("nodemailer").createTransport> | null = null;
	private templateLookup: Record<string, ((context: Record<string, unknown>) => string) | undefined>;

	constructor(
		settingsService: ISettingsService,
		fs: FileSystem,
		path: PathModule,
		compile: TemplateCompiler,
		mjml2html: MjmlFn,
		nodemailer: Mailer,
		logger: ILogger
	) {
		this.settingsService = settingsService;
		this.fs = fs;
		this.path = path;
		this.compile = compile;
		this.mjml2html = mjml2html;
		this.nodemailer = nodemailer;
		this.logger = logger.child({ service: SERVICE_NAME });
		this.templateLookup = {};
		this.init();
	}

	init = () => {
		const loadTemplate = (templateName: string) => {
			try {
				const templatePath = this.path.join(__dirname, `../templates/${templateName}.mjml`);
				const templateContent = this.fs.readFileSync(templatePath, "utf8");
				return this.compile(templateContent);
			} catch (error: unknown) {
				this.logger.error({ err: error, templateName }, "Failed to load email template");
			}
		};

		this.templateLookup = {
			welcomeEmailTemplate: loadTemplate("welcomeEmail"),
			employeeActivationTemplate: loadTemplate("employeeActivation"),
			passwordResetTemplate: loadTemplate("passwordReset"),
			testEmailTemplate: loadTemplate("testEmailTemplate"),
			unifiedNotificationTemplate: loadTemplate("unifiedNotification"),
		};
	};

	buildEmail = async (template: string, context: Record<string, unknown>) => {
		try {
			const mjml = this.templateLookup[template]?.(context);
			if (!mjml) {
				throw new Error(`Template ${template} not found`);
			}
			const html = await this.mjml2html(mjml);
			return html.html;
		} catch (error: unknown) {
			this.logger.error({ err: error }, "Failed to build email");
		}
	};

	private resolveStoredConfig = async (): Promise<EmailTransportConfig> => {
		const settings = await this.settingsService.getDBSettings();
		if (!settings.emailPasswordSet) return settings;
		const storedPassword = await this.settingsService.getSystemEmailPassword();
		return { ...settings, systemEmailPassword: storedPassword ?? undefined };
	};

	private resolveConfig = async (transportConfig?: EmailTransportConfig): Promise<EmailTransportConfig> => {
		if (transportConfig?.systemEmailPassword?.trim()) return transportConfig;
		const stored = await this.resolveStoredConfig();
		if (!transportConfig) return stored;
		return { ...transportConfig, systemEmailPassword: stored.systemEmailPassword };
	};

	private notConfiguredError = (): AppError => {
		return new AppError(emailErrors.notConfigured, {
			message: "Email is not configured. Set the system email host in settings.",
			service: SERVICE_NAME,
		});
	};

	assertConfigured = async (): Promise<void> => {
		const { systemEmailHost } = await this.settingsService.getDBSettings();
		if (systemEmailHost) return;
		throw this.notConfiguredError();
	};

	sendEmail = async (to: string, subject: string, html: string, transportConfig?: EmailTransportConfig) => {
		const config = await this.resolveConfig(transportConfig);
		const {
			systemEmailHost,
			systemEmailPort,
			systemEmailSecure,
			systemEmailPool,
			systemEmailUser,
			systemEmailAddress,
			systemEmailDisplayName,
			systemEmailPassword,
			systemEmailConnectionHost,
			systemEmailTLSServername,
			systemEmailIgnoreTLS,
			systemEmailRequireTLS,
			systemEmailRejectUnauthorized,
		} = config;

		if (!systemEmailHost) {
			throw this.notConfiguredError();
		}

		const emailConfig = {
			host: systemEmailHost,
			port: Number(systemEmailPort),
			secure: systemEmailSecure,
			auth: {
				user: systemEmailUser || systemEmailAddress,
				pass: systemEmailPassword,
			},
			name: systemEmailConnectionHost || "localhost",
			connectionTimeout: 5000,
			pool: systemEmailPool,
			tls: {
				rejectUnauthorized: systemEmailRejectUnauthorized,
				ignoreTLS: systemEmailIgnoreTLS,
				requireTLS: systemEmailRequireTLS,
				servername: systemEmailTLSServername,
			},
		};
		this.transporter = this.nodemailer.createTransport(emailConfig);

		try {
			await this.transporter.verify();
		} catch (error: unknown) {
			const cause = error instanceof Error ? error.message : "Unknown error";
			this.logger.warn({ err: error, host: systemEmailHost, port: emailConfig.port }, "Email transporter verification failed");
			throw new AppError(emailErrors.sendFailed, {
				message: describeSmtpFailure(error, systemEmailHost, emailConfig.port),
				service: SERVICE_NAME,
				details: { cause },
			});
		}

		const trimmedDisplayName = systemEmailDisplayName?.trim();
		const from = trimmedDisplayName && systemEmailAddress ? { name: trimmedDisplayName, address: systemEmailAddress } : systemEmailAddress;

		try {
			const info = await this.transporter.sendMail({
				to: to,
				from: from,
				subject: subject,
				html: html,
			});
			return info.messageId;
		} catch (error: unknown) {
			this.logger.error({ err: error }, "Failed to send email");
			throw new AppError(emailErrors.sendFailed, {
				message: "Failed to send email",
				service: SERVICE_NAME,
				details: { cause: error instanceof Error ? error.message : "Unknown error" },
			});
		}
	};
}
