import { describe, expect, it, jest } from "@jest/globals";
import { SettingsService } from "../../../src/domain/app-settings/app-settings.service.ts";
import type { ISettingsRepository } from "../../../src/domain/app-settings/app-settings-repository.interface.ts";
import type { ValidatedEnv } from "../../../src/config/envValidation.ts";
import type { Settings } from "../../../src/domain/app-settings/app-settings.type.ts";
import { DEFAULT_CONNECT_HOSTS } from "../../../src/domain/connect/connect.type.ts";

// ── Helpers ──────────────────────────────────────────────────────────────────

const makeEnv = (overrides?: Partial<ValidatedEnv>): ValidatedEnv =>
	({
		JWT_SECRET: "test-secret",
		TOKEN_TTL: "99d",
		NODE_ENV: "development",
		LOG_LEVEL: "debug",
		CLIENT_HOST: "http://localhost:5173",
		DB_CONNECTION_STRING: "mongodb://localhost:27017/test_db",
		DB_TYPE: "mongodb",
		STATUS_PAGE_THEMES_ENABLED: false,
		ENCRYPTION_KEY: [],
		CONNECT_ALLOWED_HOSTS: DEFAULT_CONNECT_HOSTS.join(","),
		PORT: "52345",
		CONNECT_MONGODUMP_BIN: "mongodump",
		CONNECT_MONGORESTORE_BIN: "mongorestore",
		...overrides,
	}) as ValidatedEnv;

const makeSettings = (overrides?: Partial<Settings>): Settings =>
	({
		id: "settings-1",
		checkTTL: 30,
		rollupTTL: 365,
		language: "en",
		systemEmailSecure: false,
		systemEmailPool: false,
		systemEmailIgnoreTLS: false,
		systemEmailRequireTLS: false,
		systemEmailRejectUnauthorized: false,
		showURL: true,
		pagespeedKeySet: false,
		emailPasswordSet: false,
		singleton: true,
		version: 1,
		createdAt: "2026-01-01T00:00:00Z",
		updatedAt: "2026-01-01T00:00:00Z",
		...overrides,
	}) as Settings;

const createSettingsRepo = () =>
	({
		create: jest.fn().mockResolvedValue(makeSettings()),
		findSingleton: jest.fn().mockResolvedValue(makeSettings()),
		update: jest.fn().mockResolvedValue(makeSettings()),
		findPagespeedApiKey: jest.fn().mockResolvedValue(null),
		findSystemEmailPassword: jest.fn().mockResolvedValue(null),
		deleteLegacy: jest.fn().mockResolvedValue(true),
	}) as unknown as jest.Mocked<ISettingsRepository>;

const createService = (envOverrides?: Partial<ValidatedEnv>, dbSettingsTTLMs?: number) => {
	const env = makeEnv(envOverrides);
	const service = new SettingsService(env, dbSettingsTTLMs);
	const settingsRepository = createSettingsRepo();
	service.setRepository(settingsRepository);
	return { service, settingsRepository, env };
};

// ── Tests ────────────────────────────────────────────────────────────────────

describe("SettingsService", () => {
	// ── getSettings ─────────────────────────────────────────────────────────

	describe("getSettings", () => {
		it("returns env config mapped from constructor", () => {
			const { service } = createService();
			const settings = service.getSettings();

			expect(settings).toEqual({
				setupToken: null,
				jwtSecret: "test-secret",
				jwtTTL: "99d",
				nodeEnv: "development",
				logLevel: "debug",
				clientHost: "http://localhost:5173",
				dbConnectionString: "mongodb://localhost:27017/test_db",
				dbType: "mongodb",
				statusPageThemesEnabled: false,
				clientConfig: {},
				connectAllowedHosts: [...DEFAULT_CONNECT_HOSTS],
				port: "52345",
				connectApiUrl: null,
				connectMongodumpBin: "mongodump",
				connectMongorestoreBin: "mongorestore",
			});
		});

		it("maps SETUP_TOKEN into setupToken", () => {
			const { service } = createService({ SETUP_TOKEN: "correct-setup-token" });

			expect(service.getSettings().setupToken).toBe("correct-setup-token");
		});

		it("treats an empty SETUP_TOKEN as unset", () => {
			const { service } = createService({ SETUP_TOKEN: "" });

			expect(service.getSettings().setupToken).toBeNull();
		});

		it("maps only set CLIENT_CONFIG_* env vars into clientConfig", () => {
			const { service } = createService({
				CLIENT_CONFIG_API_BASE_URL: "https://api.example.com/api/v1",
				CLIENT_CONFIG_LOG_LEVEL: "warn",
			});

			expect(service.getSettings().clientConfig).toEqual({
				apiBaseUrl: "https://api.example.com/api/v1",
				logLevel: "warn",
			});
		});

		it("splits CONNECT_ALLOWED_HOSTS into trimmed hosts, dropping empty entries", () => {
			const { service } = createService({ CONNECT_ALLOWED_HOSTS: " a.example , .b.example ," });

			expect(service.getSettings().connectAllowedHosts).toEqual(["a.example", ".b.example"]);
		});

		it("reads CONNECT_API_URL when set", () => {
			const { service } = createService({ CONNECT_API_URL: "https://connect.example.com" });

			expect(service.getSettings().connectApiUrl).toBe("https://connect.example.com");
		});

		it("reads custom tool paths", () => {
			const { service } = createService({ CONNECT_MONGODUMP_BIN: "/opt/tools/mongodump", CONNECT_MONGORESTORE_BIN: "/opt/tools/mongorestore" });

			expect(service.getSettings().connectMongodumpBin).toBe("/opt/tools/mongodump");
			expect(service.getSettings().connectMongorestoreBin).toBe("/opt/tools/mongorestore");
		});

		it("reflects custom env values", () => {
			const { service } = createService({ NODE_ENV: "production", LOG_LEVEL: "error" });
			const settings = service.getSettings();

			expect(settings.nodeEnv).toBe("production");
			expect(settings.logLevel).toBe("error");
		});
	});

	// ── areStatusPageThemesEnabled ──────────────────────────────────────────

	describe("areStatusPageThemesEnabled", () => {
		it("returns false when STATUS_PAGE_THEMES_ENABLED env is false", () => {
			const { service } = createService({ STATUS_PAGE_THEMES_ENABLED: false });

			expect(service.areStatusPageThemesEnabled()).toBe(false);
		});

		it("returns true when STATUS_PAGE_THEMES_ENABLED env is true", () => {
			const { service } = createService({ STATUS_PAGE_THEMES_ENABLED: true });

			expect(service.areStatusPageThemesEnabled()).toBe(true);
		});
	});

	// ── setRepository ───────────────────────────────────────────────────────

	describe("setRepository", () => {
		it("allows DB methods to work after being called", async () => {
			const env = makeEnv();
			const service = new SettingsService(env);
			const repo = createSettingsRepo();

			service.setRepository(repo);
			const settings = await service.getDBSettings();

			expect(settings).toEqual(makeSettings());
		});
	});

	// ── getDBSettings ───────────────────────────────────────────────────────

	describe("getDBSettings", () => {
		it("deletes legacy settings and returns singleton", async () => {
			const { service, settingsRepository } = createService();
			const expected = makeSettings();
			(settingsRepository.findSingleton as jest.Mock).mockResolvedValue(expected);

			const result = await service.getDBSettings();

			expect(settingsRepository.deleteLegacy).toHaveBeenCalled();
			expect(settingsRepository.findSingleton).toHaveBeenCalled();
			expect(result).toBe(expected);
		});

		it("creates default settings when singleton is null, then returns them", async () => {
			const { service, settingsRepository } = createService();
			const created = makeSettings();
			(settingsRepository.findSingleton as jest.Mock).mockResolvedValueOnce(null).mockResolvedValueOnce(created);

			const result = await service.getDBSettings();

			expect(settingsRepository.create).toHaveBeenCalledWith({});
			expect(settingsRepository.findSingleton).toHaveBeenCalledTimes(2);
			expect(result).toBe(created);
		});

		it("throws when settings are still null after creation attempt", async () => {
			const { service, settingsRepository } = createService();
			(settingsRepository.findSingleton as jest.Mock).mockResolvedValue(null);

			await expect(service.getDBSettings()).rejects.toThrow("Settings not found");
		});

		it("throws when repository is not set", async () => {
			const env = makeEnv();
			const service = new SettingsService(env);

			await expect(service.getDBSettings()).rejects.toThrow("Settings repository not initialized");
		});
	});

	// ── getCachedDBSettings ─────────────────────────────────────────────────

	describe("getCachedDBSettings", () => {
		it("serves a second call within the TTL from cache", async () => {
			const { service, settingsRepository } = createService();

			const first = await service.getCachedDBSettings();
			const second = await service.getCachedDBSettings();

			expect(second).toBe(first);
			expect(settingsRepository.findSingleton).toHaveBeenCalledTimes(1);
		});

		it("refetches after the TTL expires", async () => {
			const { service, settingsRepository } = createService(undefined, 0);

			await service.getCachedDBSettings();
			await service.getCachedDBSettings();

			expect(settingsRepository.findSingleton).toHaveBeenCalledTimes(2);
		});

		it("shares one in-flight fetch between concurrent calls", async () => {
			const { service, settingsRepository } = createService();

			await Promise.all([service.getCachedDBSettings(), service.getCachedDBSettings(), service.getCachedDBSettings()]);

			expect(settingsRepository.findSingleton).toHaveBeenCalledTimes(1);
		});

		it("does not cache a rejected fetch, the next call retries", async () => {
			const { service, settingsRepository } = createService();
			(settingsRepository.findSingleton as jest.Mock).mockRejectedValueOnce(new Error("db down")).mockResolvedValueOnce(makeSettings());

			await expect(service.getCachedDBSettings()).rejects.toThrow("db down");
			await expect(service.getCachedDBSettings()).resolves.toEqual(makeSettings());
			expect(settingsRepository.findSingleton).toHaveBeenCalledTimes(2);
		});

		it("refetches after updateDbSettings so the write is visible immediately", async () => {
			const { service, settingsRepository } = createService();

			await service.getCachedDBSettings();
			await service.updateDbSettings({ checkTTL: 60 }, ["superadmin"]);
			await service.getCachedDBSettings();

			expect(settingsRepository.findSingleton).toHaveBeenCalledTimes(2);
		});
	});

	// ── updateDbSettings ────────────────────────────────────────────────────

	describe("updateDbSettings", () => {
		it("delegates to repository and returns updated settings", async () => {
			const updated = makeSettings({ checkTTL: 60 });
			const { service, settingsRepository } = createService();
			(settingsRepository.update as jest.Mock).mockResolvedValue(updated);

			const result = await service.updateDbSettings({ checkTTL: 60 }, ["superadmin"]);

			expect(result).toBe(updated);
			expect(settingsRepository.update).toHaveBeenCalledWith({ checkTTL: 60 });
		});

		it("throws when repository is not set", async () => {
			const env = makeEnv();
			const service = new SettingsService(env);

			await expect(service.updateDbSettings({ checkTTL: 60 }, ["superadmin"])).rejects.toThrow("Settings repository not initialized");
		});

		it("rejects a summary retention shorter than the check retention sent with it", async () => {
			const { service, settingsRepository } = createService();

			await expect(service.updateDbSettings({ checkTTL: 90, rollupTTL: 30 }, ["superadmin"])).rejects.toMatchObject({ status: 422 });
			expect(settingsRepository.update).not.toHaveBeenCalled();
		});

		it("rejects a summary retention shorter than the stored check retention", async () => {
			const { service, settingsRepository } = createService();
			(settingsRepository.findSingleton as jest.Mock).mockResolvedValue(makeSettings({ checkTTL: 90 }));

			await expect(service.updateDbSettings({ rollupTTL: 30 }, ["superadmin"])).rejects.toMatchObject({ status: 422 });
			expect(settingsRepository.update).not.toHaveBeenCalled();
		});

		it("rejects a summary retention in days when check retention is unlimited", async () => {
			const { service } = createService();

			await expect(service.updateDbSettings({ checkTTL: 366, rollupTTL: 365 }, ["superadmin"])).rejects.toMatchObject({ status: 422 });
		});

		it.each([
			{ label: "equal to check retention", update: { checkTTL: 90, rollupTTL: 90 } },
			{ label: "longer than check retention", update: { checkTTL: 30, rollupTTL: 365 } },
			{ label: "unlimited", update: { checkTTL: 366, rollupTTL: 366 } },
		])("accepts a summary retention $label", async ({ update }) => {
			const { service, settingsRepository } = createService();
			(settingsRepository.update as jest.Mock).mockResolvedValue(makeSettings(update));

			await service.updateDbSettings(update, ["superadmin"]);

			expect(settingsRepository.update).toHaveBeenCalledWith(update);
		});

		it("accepts a check retention raised above the stored summary retention", async () => {
			const { service, settingsRepository } = createService();
			(settingsRepository.update as jest.Mock).mockResolvedValue(makeSettings({ checkTTL: 366 }));

			await service.updateDbSettings({ checkTTL: 366 }, ["superadmin"]);

			expect(settingsRepository.update).toHaveBeenCalledWith({ checkTTL: 366 });
			expect(settingsRepository.findSingleton).not.toHaveBeenCalled();
		});
	});

	// ── secrets ─────────────────────────────────────────────────────────────

	const SECRETS = [
		["pagespeedApiKey", "pagespeedKeySet", "clearPagespeedApiKey"],
		["systemEmailPassword", "emailPasswordSet", "clearSystemEmailPassword"],
	] as const;

	describe.each(SECRETS)("updateDbSettings %s", (field, flag, clearField) => {
		const updateArg = (settingsRepository: jest.Mocked<ISettingsRepository>) => (settingsRepository.update as jest.Mock).mock.calls[0][0];

		it.each([
			["left out", {}],
			["empty", { [field]: "" }],
			["only spaces", { [field]: "   " }],
			["empty with the clear flag false", { [field]: "", [clearField]: false }],
		])("keeps the stored secret when it is %s", async (_label, fields) => {
			const { service, settingsRepository } = createService();

			await service.updateDbSettings({ checkTTL: 60, ...fields }, ["superadmin"]);

			expect(updateArg(settingsRepository)).toEqual({ checkTTL: 60 });
		});

		it("writes a new secret with its flag true", async () => {
			const { service, settingsRepository } = createService();

			await service.updateDbSettings({ [field]: "next-secret" }, ["superadmin"]);

			expect(updateArg(settingsRepository)).toEqual({ [field]: "next-secret", [flag]: true });
		});

		it("writes a new secret sent with the clear flag false", async () => {
			const { service, settingsRepository } = createService();

			await service.updateDbSettings({ [field]: "next-secret", [clearField]: false }, ["superadmin"]);

			expect(updateArg(settingsRepository)).toEqual({ [field]: "next-secret", [flag]: true });
		});

		it("clears the secret with null and its flag false", async () => {
			const { service, settingsRepository } = createService();

			await service.updateDbSettings({ [clearField]: true }, ["superadmin"]);

			expect(updateArg(settingsRepository)).toEqual({ [field]: null, [flag]: false });
		});

		it("passes other fields through beside the secret", async () => {
			const { service, settingsRepository } = createService();

			await service.updateDbSettings({ checkTTL: 60, systemEmailHost: null, [field]: "next-secret" }, ["superadmin"]);

			expect(updateArg(settingsRepository)).toEqual({ checkTTL: 60, systemEmailHost: null, [field]: "next-secret", [flag]: true });
		});

		it("does not change the object it was given", async () => {
			const { service } = createService();
			const input = { [field]: "", [clearField]: false };

			await service.updateDbSettings(input, ["superadmin"]);

			expect(input).toEqual({ [field]: "", [clearField]: false });
		});
	});

	describe("updateDbSettings email settings", () => {
		const storedEmail = makeSettings({
			systemEmailHost: "stored.example.com",
			systemEmailUser: "stored-user",
			systemEmailRejectUnauthorized: true,
		});

		it.each([
			["systemEmailHost", { systemEmailHost: "smtp.example.com" }],
			["systemEmailHost set to null", { systemEmailHost: null }],
			["systemEmailUser set to an empty string", { systemEmailUser: "" }],
			["systemEmailTLSServername", { systemEmailTLSServername: "smtp.example.com" }],
			["systemEmailRejectUnauthorized", { systemEmailRejectUnauthorized: false }],
			["systemEmailPassword", { systemEmailPassword: "next-secret" }],
			["clearSystemEmailPassword", { clearSystemEmailPassword: true }],
			["an email field beside another setting", { checkTTL: 60, systemEmailUser: "ops" }],
		])("rejects an admin changing %s and writes nothing", async (_label, input) => {
			const { service, settingsRepository } = createService();
			(settingsRepository.findSingleton as jest.Mock).mockResolvedValue(storedEmail);

			await expect(service.updateDbSettings(input, ["admin"])).rejects.toMatchObject({ status: 403 });

			expect(settingsRepository.update).not.toHaveBeenCalled();
		});

		it("accepts unchanged email values from an admin and does not write them", async () => {
			const { service, settingsRepository } = createService();
			(settingsRepository.findSingleton as jest.Mock).mockResolvedValue(storedEmail);

			await service.updateDbSettings(
				{
					checkTTL: 60,
					systemEmailHost: "stored.example.com",
					systemEmailUser: "stored-user",
					systemEmailDisplayName: null,
					systemEmailRejectUnauthorized: true,
					systemEmailPassword: "",
					clearSystemEmailPassword: false,
				},
				["admin"]
			);

			expect(settingsRepository.update).toHaveBeenCalledWith({ checkTTL: 60 });
		});

		it("lets an admin change the other settings", async () => {
			const { service, settingsRepository } = createService();

			await service.updateDbSettings({ checkTTL: 60, showURL: true }, ["admin"]);

			expect(settingsRepository.update).toHaveBeenCalledWith({ checkTTL: 60, showURL: true });
		});

		it("lets a superadmin change them", async () => {
			const { service, settingsRepository } = createService();

			await service.updateDbSettings({ systemEmailHost: "smtp.example.com" }, ["superadmin"]);

			expect(settingsRepository.update).toHaveBeenCalledWith({ systemEmailHost: "smtp.example.com" });
		});
	});

	describe("updateDbSettings both secrets", () => {
		it("replaces one and clears the other in the same update", async () => {
			const { service, settingsRepository } = createService();

			await service.updateDbSettings({ pagespeedApiKey: "next-key", clearSystemEmailPassword: true }, ["superadmin"]);

			expect(settingsRepository.update).toHaveBeenCalledWith({
				pagespeedApiKey: "next-key",
				pagespeedKeySet: true,
				systemEmailPassword: null,
				emailPasswordSet: false,
			});
		});
	});

	describe("getPagespeedApiKey", () => {
		it("returns the repository's key", async () => {
			const { service, settingsRepository } = createService();
			(settingsRepository.findPagespeedApiKey as jest.Mock).mockResolvedValue("stored-key");

			expect(await service.getPagespeedApiKey()).toBe("stored-key");
		});

		it("returns null when none is stored", async () => {
			const { service } = createService();

			expect(await service.getPagespeedApiKey()).toBeNull();
		});

		it("throws when repository is not set", async () => {
			const service = new SettingsService(makeEnv());

			await expect(service.getPagespeedApiKey()).rejects.toThrow("Settings repository not initialized");
		});
	});

	describe("getSystemEmailPassword", () => {
		it("returns the repository's password", async () => {
			const { service, settingsRepository } = createService();
			(settingsRepository.findSystemEmailPassword as jest.Mock).mockResolvedValue("stored-pass");

			expect(await service.getSystemEmailPassword()).toBe("stored-pass");
		});

		it("returns null when none is stored", async () => {
			const { service } = createService();

			expect(await service.getSystemEmailPassword()).toBeNull();
		});

		it("throws when repository is not set", async () => {
			const service = new SettingsService(makeEnv());

			await expect(service.getSystemEmailPassword()).rejects.toThrow("Settings repository not initialized");
		});
	});
});
