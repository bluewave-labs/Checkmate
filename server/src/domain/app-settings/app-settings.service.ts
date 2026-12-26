import { ISettingsRepository } from "@/domain/app-settings/app-settings-repository.interface.js";
import {
	DeploymentType,
	Settings,
	SettingsUpdate,
	SettingsUpdateInput,
	type ClientRuntimeConfig,
	type DbType,
	type QueueMode,
} from "@/domain/app-settings/app-settings.type.js";
import { AppError, internalError } from "@/utils/AppError.js";
import { appSettingsErrors } from "@/domain/app-settings/app-settings.errors.js";
import { emailTransportConfigSchema } from "@/domain/app-settings/app-settings.schema.js";
import type { UserRole } from "@/domain/users/user.type.js";
import { ValidatedEnv } from "@/config/envValidation.js";
import type { StringValue } from "ms";
import { MS_PER_MINUTE } from "@/utils/time.js";
import { toSecretAction } from "@/utils/secretField.js";

const SERVICE_NAME = "SettingsService";

export type EnvConfig = {
	setupToken: string | null;
	jwtSecret: string;
	jwtTTL: StringValue;
	nodeEnv: string;
	logLevel: string;
	clientHost: string;
	dbConnectionString: string;
	dbType: DbType;
	queueMode: QueueMode;
	queuePrimaryProcesses: boolean;
	statusPageThemesEnabled: boolean;
	clientConfig: ClientRuntimeConfig;
	telemetryEnabled: boolean;
	telemetryUrl: string;
	deployment: DeploymentType;
	port: string;
	connectAllowedHosts: string[];
	connectApiUrl: string | null;
	connectMongodumpBin: string;
	connectMongorestoreBin: string;
};

export interface ISettingsService {
	getSettings(): EnvConfig;
	areStatusPageThemesEnabled(): boolean;
	getDBSettings(): Promise<Settings>;
	getCachedDBSettings(): Promise<Settings>;
	updateDbSettings(newSettings: SettingsUpdateInput, actorRoles: UserRole[]): Promise<Settings>;
	getPagespeedApiKey(): Promise<string | null>;
	getSystemEmailPassword(): Promise<string | null>;
}

const DB_SETTINGS_CACHE_TTL_MS = MS_PER_MINUTE;

const EMAIL_SETTINGS_FIELDS = emailTransportConfigSchema.omit({ systemEmailPassword: true }).keyof().options;

type SecretField = "pagespeedApiKey" | "systemEmailPassword";
type SecretFlag = "pagespeedKeySet" | "emailPasswordSet";

type CachedSettings = {
	value: Promise<Settings>;
	expiresAt: number;
};
export class SettingsService implements ISettingsService {
	static SERVICE_NAME = SERVICE_NAME;
	private settings: EnvConfig;
	private settingsRepository: ISettingsRepository | null = null;
	private dbSettingsCache: CachedSettings | null = null;

	constructor(
		env: ValidatedEnv,
		private dbSettingsTTLMs: number = DB_SETTINGS_CACHE_TTL_MS
	) {
		this.settings = {
			setupToken: env.SETUP_TOKEN || null,
			jwtSecret: env.JWT_SECRET,
			jwtTTL: env.TOKEN_TTL as StringValue,
			nodeEnv: env.NODE_ENV,
			logLevel: env.LOG_LEVEL,
			clientHost: env.CLIENT_HOST,
			dbConnectionString: env.DB_CONNECTION_STRING,
			dbType: env.DB_TYPE,
			queueMode: env.QUEUE_MODE,
			queuePrimaryProcesses: env.QUEUE_PRIMARY_PROCESSES,
			statusPageThemesEnabled: env.STATUS_PAGE_THEMES_ENABLED,
			clientConfig: {
				...(env.CLIENT_CONFIG_API_BASE_URL && { apiBaseUrl: env.CLIENT_CONFIG_API_BASE_URL }),
				...(env.CLIENT_CONFIG_CLIENT_HOST && { clientHost: env.CLIENT_CONFIG_CLIENT_HOST }),
				...(env.CLIENT_CONFIG_LOG_LEVEL && { logLevel: env.CLIENT_CONFIG_LOG_LEVEL }),
			},
			telemetryEnabled: env.TELEMETRY_ENABLED,
			telemetryUrl: env.TELEMETRY_URL,
			deployment: env.CHECKMATE_DEPLOYMENT,
			port: env.PORT,
			connectAllowedHosts: env.CONNECT_ALLOWED_HOSTS.split(",")
				.map((host) => host.trim())
				.filter(Boolean),
			connectApiUrl: env.CONNECT_API_URL ?? null,
			connectMongodumpBin: env.CONNECT_MONGODUMP_BIN,
			connectMongorestoreBin: env.CONNECT_MONGORESTORE_BIN,
		};
	}

	setRepository(settingsRepository: ISettingsRepository) {
		this.settingsRepository = settingsRepository;
	}

	getSettings() {
		return this.settings;
	}

	areStatusPageThemesEnabled() {
		return this.settings.statusPageThemesEnabled;
	}

	private getRepository(): ISettingsRepository {
		if (!this.settingsRepository) {
			throw new AppError(internalError, {
				message: "Settings repository not initialized. Call setRepository() after DB connect.",
				service: SERVICE_NAME,
			});
		}
		return this.settingsRepository;
	}

	private assertRollupTTLNotBelowCheckTTL = async (newSettings: SettingsUpdate): Promise<void> => {
		if (typeof newSettings.rollupTTL !== "number") return;
		const checkTTL = newSettings.checkTTL ?? (await this.getDBSettings()).checkTTL;
		if (newSettings.rollupTTL >= checkTTL) return;
		throw new AppError(appSettingsErrors.rollupTTLBelowCheckTTL, { service: SERVICE_NAME });
	};

	private changesEmailSettings = async (newSettings: SettingsUpdateInput): Promise<boolean> => {
		if (toSecretAction(newSettings.systemEmailPassword ?? undefined, newSettings.clearSystemEmailPassword) !== "keep") return true;
		const sentFields = EMAIL_SETTINGS_FIELDS.filter((field) => newSettings[field] !== undefined);
		if (sentFields.length === 0) return false;
		const stored = await this.getDBSettings();
		return sentFields.some((field) => (newSettings[field] || null) !== (stored[field] || null));
	};

	private dropEmailSettings = (newSettings: SettingsUpdateInput): SettingsUpdateInput => {
		const { systemEmailPassword: _password, clearSystemEmailPassword: _clear, ...rest } = newSettings;
		for (const field of EMAIL_SETTINGS_FIELDS) delete rest[field];
		return rest;
	};

	private restrictEmailSettings = async (newSettings: SettingsUpdateInput, actorRoles: UserRole[]): Promise<SettingsUpdateInput> => {
		if (actorRoles.includes("superadmin")) return newSettings;
		if (await this.changesEmailSettings(newSettings)) {
			throw new AppError(appSettingsErrors.emailSettingsSuperadminOnly, { service: SERVICE_NAME });
		}
		return this.dropEmailSettings(newSettings);
	};

	private applySecret = (update: SettingsUpdate, field: SecretField, flag: SecretFlag, clear: boolean | undefined): void => {
		const action = toSecretAction(update[field] ?? undefined, clear);
		if (action === "keep") {
			delete update[field];
			return;
		}
		if (action === "clear") {
			update[field] = null;
			update[flag] = false;
			return;
		}
		update[flag] = true;
	};

	updateDbSettings = async (newSettings: SettingsUpdateInput, actorRoles: UserRole[]) => {
		const allowed = await this.restrictEmailSettings(newSettings, actorRoles);
		await this.assertRollupTTLNotBelowCheckTTL(allowed);
		const { clearPagespeedApiKey, clearSystemEmailPassword, ...update } = allowed;
		this.applySecret(update, "pagespeedApiKey", "pagespeedKeySet", clearPagespeedApiKey);
		this.applySecret(update, "systemEmailPassword", "emailPasswordSet", clearSystemEmailPassword);
		const updated = await this.getRepository().update(update);
		this.dbSettingsCache = null;
		return updated;
	};

	getPagespeedApiKey = async () => {
		return this.getRepository().findPagespeedApiKey();
	};

	getSystemEmailPassword = async () => {
		return this.getRepository().findSystemEmailPassword();
	};

	getDBSettings = async () => {
		const repo = this.getRepository();
		// Remove any old settings
		await repo.deleteLegacy();

		let settings = await repo.findSingleton();
		if (settings === null) {
			await repo.create({});
			settings = await repo.findSingleton();
		}

		if (!settings) {
			throw new AppError(internalError, { message: "Settings not found", service: SERVICE_NAME });
		}

		return settings;
	};

	getCachedDBSettings = async () => {
		const hit = this.dbSettingsCache;
		if (hit && hit.expiresAt > Date.now()) {
			return hit.value;
		}
		const entry: CachedSettings = { value: this.getDBSettings(), expiresAt: Date.now() + this.dbSettingsTTLMs };
		this.dbSettingsCache = entry;
		entry.value.catch(() => {
			if (this.dbSettingsCache === entry) this.dbSettingsCache = null;
		});
		return entry.value;
	};
}
