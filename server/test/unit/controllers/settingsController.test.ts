import { describe, expect, it, jest } from "@jest/globals";
import SettingsController from "../../../src/api/controllers/settingsController.ts";
import type { Settings } from "../../../src/domain/app-settings/app-settings.type.ts";

const makeSettings = (overrides?: Partial<Settings>): Settings =>
	({
		id: "settings-1",
		checkTTL: 30,
		rollupTTL: 365,
		language: "en",
		jwtSecret: "jwt-secret",
		pagespeedKeySet: true,
		emailPasswordSet: false,
		mcpEnabled: false,
		showURL: true,
		singleton: true,
		version: 2,
		globalProxyEnabled: false,
		telemetryInstanceId: "telemetry-id",
		createdAt: "2026-01-01T00:00:00Z",
		updatedAt: "2026-01-01T00:00:00Z",
		...overrides,
	}) as Settings;

const setup = () => {
	const settingsService = {
		getSettings: jest.fn().mockReturnValue({}),
		getDBSettings: jest.fn(),
		updateDbSettings: jest.fn(),
		updateEmailSettings: jest.fn<() => Promise<Settings>>(),
	};
	const emailService = { buildEmail: jest.fn(), sendEmail: jest.fn() };
	const proxiesService = {
		getProxySummary: jest.fn<() => Promise<unknown>>().mockResolvedValue({ id: "proxy-1", name: "Egress", host: "proxy.internal", port: 3128 }),
	};
	const controller = new SettingsController(settingsService as any, emailService as any, proxiesService as any, {} as any, {} as any);
	return { controller, settingsService, emailService, proxiesService };
};

describe("SettingsController", () => {
	describe("buildAppSettings", () => {
		it("returns the secret flags inside settings and not at the top level", async () => {
			const { controller } = setup();

			const result = await controller.buildAppSettings(makeSettings());

			expect(Object.keys(result).sort()).toEqual(["globalProxy", "settings"]);
			expect(result.settings.pagespeedKeySet).toBe(true);
			expect(result.settings.emailPasswordSet).toBe(false);
		});

		it("leaves version, jwtSecret and telemetryInstanceId out of settings", async () => {
			const { controller } = setup();

			const result = await controller.buildAppSettings(makeSettings());

			expect(result.settings).not.toHaveProperty("version");
			expect(result.settings).not.toHaveProperty("jwtSecret");
			expect(result.settings).not.toHaveProperty("telemetryInstanceId");
		});

		it("returns no secret for settings read from the repository", async () => {
			const { controller } = setup();

			const result = await controller.buildAppSettings(makeSettings());

			expect(result.settings).not.toHaveProperty("pagespeedApiKey");
			expect(result.settings).not.toHaveProperty("systemEmailPassword");
		});

		it("does not change the settings it was given", async () => {
			const { controller } = setup();
			const settings = makeSettings();

			await controller.buildAppSettings(settings);

			expect(settings.jwtSecret).toBe("jwt-secret");
			expect(settings.version).toBe(2);
		});

		it.each([[true], [false]])("returns mcpEnabled %j inside settings, from the stored settings", async (mcpEnabled) => {
			const { controller, settingsService } = setup();

			const result = await controller.buildAppSettings(makeSettings({ mcpEnabled }));

			expect(result.settings.mcpEnabled).toBe(mcpEnabled);
			expect(result).not.toHaveProperty("mcpEnabled");
			expect(settingsService.getSettings).not.toHaveBeenCalled();
		});

		it("returns no global proxy when it is disabled", async () => {
			const { controller, proxiesService } = setup();

			const result = await controller.buildAppSettings(makeSettings({ globalProxyEnabled: false, globalProxyId: "proxy-1" }));

			expect(result.globalProxy).toBeNull();
			expect(proxiesService.getProxySummary).not.toHaveBeenCalled();
		});

		it("returns the global proxy's summary when it is enabled", async () => {
			const { controller, proxiesService } = setup();

			const result = await controller.buildAppSettings(makeSettings({ globalProxyEnabled: true, globalProxyId: "proxy-1" }));

			expect(proxiesService.getProxySummary).toHaveBeenCalledWith("proxy-1");
			expect(result.globalProxy).toEqual({ id: "proxy-1", name: "Egress", host: "proxy.internal", port: 3128 });
		});
	});

	describe("updateEmailSettings", () => {
		it("writes the email settings and returns the updated settings", async () => {
			const { controller, settingsService } = setup();
			settingsService.updateEmailSettings.mockResolvedValue(makeSettings({ systemEmailHost: "smtp.example.com" }));
			const res = { json: jest.fn() };

			await controller.updateEmailSettings({ body: { systemEmailHost: "smtp.example.com" } } as any, res as any, jest.fn());

			expect(settingsService.updateEmailSettings).toHaveBeenCalledWith({ systemEmailHost: "smtp.example.com" });
			expect(res.json).toHaveBeenCalledWith(
				expect.objectContaining({
					success: true,
					data: expect.objectContaining({ settings: expect.objectContaining({ systemEmailHost: "smtp.example.com" }) }),
				})
			);
		});

		it("passes no general setting to the service", async () => {
			const { controller, settingsService } = setup();
			settingsService.updateEmailSettings.mockResolvedValue(makeSettings());

			await controller.updateEmailSettings(
				{ body: { systemEmailHost: "smtp.example.com", checkTTL: 1 } } as any,
				{ json: jest.fn() } as any,
				jest.fn()
			);

			expect(settingsService.updateEmailSettings).toHaveBeenCalledWith({ systemEmailHost: "smtp.example.com" });
			expect(settingsService.updateDbSettings).not.toHaveBeenCalled();
		});
	});
});
