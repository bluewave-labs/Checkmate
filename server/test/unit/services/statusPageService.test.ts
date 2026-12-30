import { describe, expect, it, jest } from "@jest/globals";
import { StatusPageService } from "../../../src/domain/status-pages/status-page.service.ts";
import type { IStatusPagesRepository } from "../../../src/domain/status-pages/status-page-repository.interface.ts";
import type { ISettingsService } from "../../../src/domain/app-settings/app-settings.service.ts";
import type { IMonitorsRepository } from "../../../src/domain/monitors/monitor.repository.interface.ts";
import type { IChecksRepository } from "../../../src/domain/checks/check.repository.interface.ts";
import type { IIncidentsRepository } from "../../../src/domain/incidents/incident.repository.interface.ts";
import type { IMaintenanceWindowsRepository } from "../../../src/domain/maintenance-windows/maintenance-window.repository.interface.ts";
import type { MaintenanceWindow } from "../../../src/domain/maintenance-windows/maintenance-window.type.ts";
import type { CheckSnapshot } from "../../../src/domain/checks/check.type.ts";
import type { Monitor } from "../../../src/domain/monitors/monitor.type.ts";
import type { StatusPage } from "../../../src/domain/status-pages/status-page.type.ts";
import { DEFAULT_STATUS_PAGE_THEME, DEFAULT_STATUS_PAGE_THEME_MODE } from "../../../src/domain/status-pages/status-page.type.ts";

// ── Helpers ──────────────────────────────────────────────────────────────────

const makeStatusPage = (overrides?: Partial<StatusPage>): StatusPage =>
	({
		id: "sp-1",
		teamId: "team-1",
		userId: "user-1",
		url: "my-status-page",
		companyName: "Test Co",
		timezone: "UTC",
		monitors: ["mon-1"],
		theme: "modern",
		themeMode: "dark",
		createdAt: "2026-01-01T00:00:00Z",
		updatedAt: "2026-01-01T00:00:00Z",
		...overrides,
	}) as StatusPage;

const createRepo = () =>
	({
		create: jest.fn().mockResolvedValue(makeStatusPage()),
		findByUrl: jest.fn().mockResolvedValue(makeStatusPage()),
		findByCustomDomain: jest.fn().mockResolvedValue(makeStatusPage()),
		findByTeamId: jest.fn().mockResolvedValue([makeStatusPage()]),
		updateById: jest.fn().mockResolvedValue(makeStatusPage()),
		deleteById: jest.fn().mockResolvedValue(makeStatusPage()),
		removeMonitorFromStatusPages: jest.fn().mockResolvedValue(1),
	}) as unknown as jest.Mocked<IStatusPagesRepository>;

const makeMonitor = (overrides?: Partial<Monitor>): Monitor =>
	({
		id: "mon-1",
		name: "API Health",
		type: "http",
		status: "up",
		url: "http://internal.example.com/health",
		port: 8080,
		uptimePercentage: 99.9,
		recentChecks: [],
		secret: "super-secret-bearer-token",
		userId: "user-1",
		teamId: "team-1",
		notifications: ["notif-1"],
		jsonPath: "$.status",
		expectedValue: "ok",
		matchMethod: "equal",
		useAdvancedMatching: true,
		customUpCodes: ["200"],
		dnsServer: "10.0.0.53",
		dnsRecordType: "A",
		ignoreTlsErrors: false,
		cpuAlertThreshold: 90,
		memoryAlertThreshold: 90,
		diskAlertThreshold: 90,
		tempAlertThreshold: 90,
		selectedDisks: ["sda"],
		...overrides,
	}) as Monitor;

const createSettingsService = (themesEnabled: boolean, clientHost = "http://localhost:5173", showURL = false) =>
	({
		areStatusPageThemesEnabled: jest.fn().mockReturnValue(themesEnabled),
		getSettings: jest.fn().mockReturnValue({ clientHost }),
		getDBSettings: jest.fn().mockResolvedValue({ showURL, checkTTL: 30 }),
	}) as unknown as jest.Mocked<ISettingsService>;

const createMonitorsRepo = () =>
	({
		findByIds: jest.fn().mockResolvedValue([makeMonitor()]),
		countByIdsAndTeamId: jest.fn<IMonitorsRepository["countByIdsAndTeamId"]>().mockResolvedValue(1),
	}) as unknown as jest.Mocked<IMonitorsRepository>;

const createChecksRepo = () =>
	({
		getDailyStatusBuckets: jest.fn().mockResolvedValue([]),
	}) as unknown as jest.Mocked<IChecksRepository>;

const createIncidentsRepo = () =>
	({
		findByMonitorIdAndDate: jest.fn().mockResolvedValue([]),
	}) as unknown as jest.Mocked<IIncidentsRepository>;

const createMaintenanceWindowsRepo = () =>
	({
		findByMonitorIds: jest.fn().mockResolvedValue([]),
	}) as unknown as jest.Mocked<IMaintenanceWindowsRepository>;

const makeMaintenanceWindow = (overrides?: Partial<MaintenanceWindow>): MaintenanceWindow => ({
	id: "mw-1",
	monitorIds: ["mon-1"],
	teamId: "team-1",
	active: true,
	name: "Scheduled Maintenance",
	description: "Routine database maintenance",
	duration: 60,
	durationUnit: "minutes",
	repeat: 0,
	start: "2026-06-01T11:30:00.000Z",
	end: "2026-06-01T12:30:00.000Z",
	createdAt: "2026-05-01T00:00:00.000Z",
	updatedAt: "2026-05-01T00:00:00.000Z",
	...overrides,
});

const createService = (themesEnabled = true, clientHost = "http://localhost:5173", showURL = false) => {
	const repo = createRepo();
	const settingsService = createSettingsService(themesEnabled, clientHost, showURL);
	const monitorsRepo = createMonitorsRepo();
	const checksRepo = createChecksRepo();
	const incidentsRepo = createIncidentsRepo();
	const maintenanceWindowsRepo = createMaintenanceWindowsRepo();
	const service = new StatusPageService(repo, settingsService, monitorsRepo, checksRepo, incidentsRepo, maintenanceWindowsRepo);
	return { service, repo, settingsService, monitorsRepo, checksRepo, incidentsRepo, maintenanceWindowsRepo };
};

// ── Tests ────────────────────────────────────────────────────────────────────

describe("StatusPageService", () => {
	describe("createStatusPage", () => {
		it("delegates to repository with all parameters when themes enabled", async () => {
			const { service, repo, monitorsRepo } = createService(true);
			const data = { companyName: "New Co", monitors: ["mon-1"], subMonitors: ["mon-1"] };
			const file = { originalname: "logo.png" } as Express.Multer.File;

			const result = await service.createStatusPage("user-1", "team-1", file, data);

			expect(monitorsRepo.countByIdsAndTeamId).toHaveBeenCalledWith(["mon-1"], "team-1");
			expect(repo.create).toHaveBeenCalledWith("user-1", "team-1", file, data);
			expect(result).toEqual(makeStatusPage());
		});

		it("passes undefined image when not provided", async () => {
			const { service, repo } = createService(true);

			await service.createStatusPage("user-1", "team-1", undefined, {});

			expect(repo.create).toHaveBeenCalledWith("user-1", "team-1", undefined, {});
		});

		it("rejects a monitor selection that the team cannot fully resolve", async () => {
			const { service, repo } = createService();
			const data = { monitors: ["mon-1", "unavailable"] };

			await expect(service.createStatusPage("user-1", "team-1", undefined, data)).rejects.toMatchObject({ status: 404 });
			expect(repo.create).not.toHaveBeenCalled();
		});

		it("strips theme fields from input and applies defaults to result when themes disabled", async () => {
			const { service, repo } = createService(false);
			const data = { companyName: "New Co", theme: "bold" as const, themeMode: "light" as const };

			const result = await service.createStatusPage("user-1", "team-1", undefined, data);

			expect(repo.create).toHaveBeenCalledWith("user-1", "team-1", undefined, { companyName: "New Co" });
			expect(result.theme).toBe(DEFAULT_STATUS_PAGE_THEME);
			expect(result.themeMode).toBe(DEFAULT_STATUS_PAGE_THEME_MODE);
		});
	});

	describe("getStatusPageByUrl", () => {
		it("delegates to repository", async () => {
			const { service, repo } = createService(true);

			const result = await service.getStatusPageByUrl("my-status-page");

			expect(repo.findByUrl).toHaveBeenCalledWith("my-status-page");
			expect(result).toEqual(makeStatusPage());
		});

		it("applies default theme when themes disabled", async () => {
			const { service } = createService(false);

			const result = await service.getStatusPageByUrl("my-status-page");

			expect(result.theme).toBe(DEFAULT_STATUS_PAGE_THEME);
			expect(result.themeMode).toBe(DEFAULT_STATUS_PAGE_THEME_MODE);
		});
	});

	describe("getStatusPageByCustomDomain", () => {
		it("delegates to repository", async () => {
			const { service, repo } = createService(true);

			const result = await service.getStatusPageByCustomDomain("status.example.com");

			expect(repo.findByCustomDomain).toHaveBeenCalledWith("status.example.com");
			expect(result).toEqual(makeStatusPage());
		});
	});

	describe("createStatusPage custom domain validation", () => {
		it("rejects custom domains that match the Checkmate instance host", async () => {
			const { service } = createService(true, "https://checkmate.example.com");

			await expect(
				service.createStatusPage("user-1", "team-1", undefined, {
					customDomain: "checkmate.example.com",
				})
			).rejects.toMatchObject({
				status: 400,
			});
		});

		it("normalizes custom domains before create", async () => {
			const { service, repo } = createService(true);

			await service.createStatusPage("user-1", "team-1", undefined, {
				customDomain: "https://Status.Example.COM",
			});

			expect(repo.create).toHaveBeenCalledWith("user-1", "team-1", undefined, expect.objectContaining({ customDomain: "status.example.com" }));
		});

		it("allows multiple status pages without a custom domain", async () => {
			const { service, repo } = createService(true);

			await service.createStatusPage("user-1", "team-1", undefined, { companyName: "First" });
			await service.createStatusPage("user-1", "team-1", undefined, { companyName: "Second" });

			expect(repo.create).toHaveBeenCalledTimes(2);
		});
	});

	describe("getStatusPagesByTeamId", () => {
		it("delegates to repository", async () => {
			const { service, repo } = createService(true);

			const result = await service.getStatusPagesByTeamId("team-1");

			expect(repo.findByTeamId).toHaveBeenCalledWith("team-1");
			expect(result).toEqual([makeStatusPage()]);
		});

		it("applies default theme to every result when themes disabled", async () => {
			const { service, repo } = createService(false);
			(repo.findByTeamId as jest.Mock).mockResolvedValue([
				makeStatusPage({ id: "sp-1", theme: "bold" }),
				makeStatusPage({ id: "sp-2", theme: "editorial" }),
			]);

			const result = await service.getStatusPagesByTeamId("team-1");

			expect(result).toHaveLength(2);
			for (const sp of result) {
				expect(sp.theme).toBe(DEFAULT_STATUS_PAGE_THEME);
				expect(sp.themeMode).toBe(DEFAULT_STATUS_PAGE_THEME_MODE);
			}
		});
	});

	describe("updateStatusPage", () => {
		it("delegates to repository with all parameters", async () => {
			const { service, repo, monitorsRepo } = createService(true);
			const updated = makeStatusPage({ companyName: "Updated Co" });
			(repo.updateById as jest.Mock).mockResolvedValue(updated);
			const file = { originalname: "new-logo.png" } as Express.Multer.File;

			const data = { companyName: "Updated Co", monitors: ["mon-1"] };
			const result = await service.updateStatusPage("sp-1", "team-1", file, data);

			expect(monitorsRepo.countByIdsAndTeamId).toHaveBeenCalledWith(["mon-1"], "team-1");
			expect(repo.updateById).toHaveBeenCalledWith("sp-1", "team-1", file, data);
			expect(result).toBe(updated);
		});

		it("leaves the saved page untouched when any selected monitor is unavailable to the team", async () => {
			const { service, repo } = createService();
			const data = { monitors: ["mon-1"], subMonitors: ["unavailable"] };

			await expect(service.updateStatusPage("sp-1", "team-1", undefined, data)).rejects.toMatchObject({ status: 404 });
			expect(repo.updateById).not.toHaveBeenCalled();
		});

		it("passes theme and themeMode through to the repository when themes enabled", async () => {
			const { service, repo } = createService(true);
			const patch = { theme: "modern" as const, themeMode: "dark" as const };

			await service.updateStatusPage("sp-1", "team-1", undefined, patch);

			expect(repo.updateById).toHaveBeenCalledWith("sp-1", "team-1", undefined, patch);
		});

		it("strips theme fields from input and applies defaults to result when themes disabled", async () => {
			const { service, repo } = createService(false);
			const patch = { companyName: "Updated Co", theme: "modern" as const, themeMode: "dark" as const };

			const result = await service.updateStatusPage("sp-1", "team-1", undefined, patch);

			expect(repo.updateById).toHaveBeenCalledWith("sp-1", "team-1", undefined, { companyName: "Updated Co" });
			expect(result.theme).toBe(DEFAULT_STATUS_PAGE_THEME);
			expect(result.themeMode).toBe(DEFAULT_STATUS_PAGE_THEME_MODE);
		});
	});

	describe("getPublicStatusPagePayload", () => {
		const SENSITIVE_FIELDS = [
			"secret",
			"userId",
			"teamId",
			"notifications",
			"jsonPath",
			"expectedValue",
			"matchMethod",
			"useAdvancedMatching",
			"customUpCodes",
			"dnsServer",
			"dnsRecordType",
			"ignoreTlsErrors",
			"cpuAlertThreshold",
			"memoryAlertThreshold",
			"diskAlertThreshold",
			"tempAlertThreshold",
			"selectedDisks",
		] as const;

		const publishedPage = () => makeStatusPage({ isPublished: true });

		it("never exposes secret or internal fields — even when showURL is ON (regression)", async () => {
			const { service } = createService(true, "http://localhost:5173", true);

			const { monitors } = await service.getPublicStatusPagePayload(publishedPage());

			expect(monitors).toHaveLength(1);
			for (const field of SENSITIVE_FIELDS) {
				expect(monitors[0]).not.toHaveProperty(field);
			}
		});

		it("withholds the same fields when showURL is OFF", async () => {
			const { service } = createService(true, "http://localhost:5173", false);

			const { monitors } = await service.getPublicStatusPagePayload(publishedPage());

			for (const field of SENSITIVE_FIELDS) {
				expect(monitors[0]).not.toHaveProperty(field);
			}
		});

		it("includes url/port only when showURL is ON", async () => {
			const withShowURL = createService(true, "http://localhost:5173", true);
			const withoutShowURL = createService(true, "http://localhost:5173", false);

			const shown = await withShowURL.service.getPublicStatusPagePayload(publishedPage());
			const hidden = await withoutShowURL.service.getPublicStatusPagePayload(publishedPage());

			expect(shown.monitors[0]).toHaveProperty("url", "http://internal.example.com/health");
			expect(shown.monitors[0]).toHaveProperty("port", 8080);
			expect(shown.monitors[0]).not.toHaveProperty("secret");
			expect(hidden.monitors[0]).not.toHaveProperty("url");
			expect(hidden.monitors[0]).not.toHaveProperty("port");
		});

		it("keeps the display fields the public themes consume", async () => {
			const { service } = createService();

			const { monitors } = await service.getPublicStatusPagePayload(publishedPage());

			expect(monitors[0]).toMatchObject({
				id: "mon-1",
				name: "API Health",
				type: "http",
				status: "up",
				uptimePercentage: 99.9,
				recentChecks: [],
			});
			expect(monitors[0]).not.toHaveProperty("checks");
		});

		it("orders monitors to match the status page's monitor list", async () => {
			const { service, monitorsRepo } = createService();
			(monitorsRepo.findByIds as jest.Mock).mockResolvedValue([makeMonitor({ id: "mon-1" }), makeMonitor({ id: "mon-2" })]);
			const page = makeStatusPage({ isPublished: true, monitors: ["mon-2", "mon-1"] });

			const { monitors } = await service.getPublicStatusPagePayload(page);

			expect(monitors.map((monitor) => monitor.id)).toEqual(["mon-2", "mon-1"]);
		});

		it.each(["latest", "30d"] as const)("limits %s page references to monitors returned for the page's team", async (range) => {
			const { service, monitorsRepo, checksRepo } = createService();
			monitorsRepo.findByIds.mockResolvedValue([makeMonitor({ id: "secondary" }), makeMonitor({ id: "primary" })]);
			const page = makeStatusPage({
				monitors: ["primary", "retired"],
				subMonitors: ["secondary", "retired"],
				originalMonitors: ["retired", "primary"],
			});

			const payload = await service.getPublicStatusPagePayload(page, range);

			expect(monitorsRepo.findByIds).toHaveBeenCalledWith(["primary", "retired", "secondary"], expect.objectContaining({ teamId: page.teamId }));
			expect(payload.statusPage).toMatchObject({ monitors: ["primary"], subMonitors: ["secondary"], originalMonitors: ["primary"] });
			expect(payload.monitors.map((monitor) => monitor.id)).toEqual(["primary"]);
			if (range === "30d") {
				expect(checksRepo.getDailyStatusBuckets).toHaveBeenCalledWith(["primary"], 30, "UTC");
			}
		});

		it("serves a published page to an anonymous requester", async () => {
			const { service } = createService();

			await expect(service.getPublicStatusPagePayload(publishedPage())).resolves.toMatchObject({
				statusPage: expect.objectContaining({ id: "sp-1" }),
			});
		});

		describe("range", () => {
			it("includes the page timezone but omits other range-mode fields and never queries buckets for the default (latest) range", async () => {
				const { service, checksRepo, monitorsRepo } = createService();

				const implicitLatest = await service.getPublicStatusPagePayload(publishedPage());
				const explicitLatest = await service.getPublicStatusPagePayload(publishedPage(), "latest");

				for (const payload of [implicitLatest, explicitLatest]) {
					expect(payload).not.toHaveProperty("range");
					expect(payload.bucketTimezone).toBe("UTC");
					expect(payload).not.toHaveProperty("checkTTLDays");
					expect(payload.monitors[0]).not.toHaveProperty("dailyChecks");
				}
				expect(checksRepo.getDailyStatusBuckets).not.toHaveBeenCalled();
				expect(monitorsRepo.findByIds).toHaveBeenCalledWith(["mon-1"], { teamId: "team-1", recentChecks: "all" });
			});

			it("returns the page's configured timezone for the latest range so tooltips are not rendered in UTC", async () => {
				const { service } = createService();
				const page = makeStatusPage({ isPublished: true, timezone: "Asia/Shanghai" });

				const payload = await service.getPublicStatusPagePayload(page, "latest");

				expect(payload.bucketTimezone).toBe("Asia/Shanghai");
			});

			it("attaches dailyChecks, passes the repo-trimmed recentChecks through, and echoes range metadata for a day range", async () => {
				const { service, checksRepo, monitorsRepo } = createService();
				const bucket = { monitorId: "mon-1", date: "2026-08-01", totalChecks: 10, upChecks: 9, downChecks: 1, avgResponseTime: 120 };
				const hardwareSnapshot = { id: "chk-1" } as CheckSnapshot;
				(checksRepo.getDailyStatusBuckets as jest.Mock).mockResolvedValue([bucket]);
				(monitorsRepo.findByIds as jest.Mock).mockResolvedValue([
					makeMonitor({ id: "mon-1", type: "hardware", recentChecks: [hardwareSnapshot] }),
					makeMonitor({ id: "mon-2", recentChecks: [] }),
				]);
				const page = makeStatusPage({ isPublished: true, timezone: "America/Toronto", monitors: ["mon-1", "mon-2"] });

				const payload = await service.getPublicStatusPagePayload(page, "30d");

				expect(checksRepo.getDailyStatusBuckets).toHaveBeenCalledWith(["mon-1", "mon-2"], 30, "America/Toronto");
				expect(monitorsRepo.findByIds).toHaveBeenCalledWith(["mon-1", "mon-2"], { teamId: "team-1", recentChecks: "latestHardware" });
				expect(payload).toMatchObject({ range: "30d", bucketTimezone: "America/Toronto", checkTTLDays: 30 });
				expect(payload.monitors[0].recentChecks).toEqual([hardwareSnapshot]);
				expect(payload.monitors[0].dailyChecks).toEqual([bucket]);
				expect(payload.monitors[1].recentChecks).toEqual([]);
				expect(payload.monitors[1].dailyChecks).toEqual([]);
				for (const field of SENSITIVE_FIELDS) {
					expect(payload.monitors[0]).not.toHaveProperty(field);
				}
			});

			it("buckets in the page timezone and defaults dailyChecks to empty", async () => {
				const { service, checksRepo } = createService();

				const payload = await service.getPublicStatusPagePayload(publishedPage(), "60d");

				expect(checksRepo.getDailyStatusBuckets).toHaveBeenCalledWith(["mon-1"], 60, "UTC");
				expect(payload.bucketTimezone).toBe("UTC");
				expect(payload.monitors[0].dailyChecks).toEqual([]);
			});
		});
	});

	describe("getPublicStatusPageByUrl", () => {
		it("rejects an unpublished page for a mismatched or absent requester team (403)", async () => {
			const { service, repo } = createService();
			(repo.findByUrl as jest.Mock).mockResolvedValue(makeStatusPage({ isPublished: false, teamId: "team-A" }));

			await expect(service.getPublicStatusPageByUrl("my-status-page", "team-B", "latest")).rejects.toMatchObject({ status: 403 });
			await expect(service.getPublicStatusPageByUrl("my-status-page", undefined, "latest")).rejects.toMatchObject({ status: 403 });
		});

		it("serves an unpublished page to its own team", async () => {
			const { service, repo } = createService();
			(repo.findByUrl as jest.Mock).mockResolvedValue(makeStatusPage({ isPublished: false, teamId: "team-A" }));

			const { monitors } = await service.getPublicStatusPageByUrl("my-status-page", "team-A", "latest");

			expect(monitors).toHaveLength(1);
		});

		it("does not bypass the unpublished-page 403 for a range request", async () => {
			const { service, repo, checksRepo } = createService();
			(repo.findByUrl as jest.Mock).mockResolvedValue(makeStatusPage({ isPublished: false, teamId: "team-A" }));

			await expect(service.getPublicStatusPageByUrl("my-status-page", undefined, "90d")).rejects.toMatchObject({ status: 403 });
			expect(checksRepo.getDailyStatusBuckets).not.toHaveBeenCalled();
		});
	});

	describe("getPublicMonitorIncidents", () => {
		const publishedPage = () => makeStatusPage({ isPublished: true, url: "my-status-page", monitors: ["mon-1"], teamId: "team-1" });

		it("rejects an unpublished page (403)", async () => {
			const { service, repo } = createService();
			(repo.findByUrl as jest.Mock).mockResolvedValue(makeStatusPage({ isPublished: false }));
			await expect(service.getPublicMonitorIncidents("my-status-page", "mon-1", "2026-08-01")).rejects.toMatchObject({ status: 403 });
		});

		it("rejects if monitor is not on the page (404)", async () => {
			const { service, repo } = createService();
			(repo.findByUrl as jest.Mock).mockResolvedValue(publishedPage());
			await expect(service.getPublicMonitorIncidents("my-status-page", "mon-99", "2026-08-01")).rejects.toMatchObject({ status: 404 });
		});

		it("skips the incident query for an unavailable monitor on a saved page", async () => {
			const { service, repo, monitorsRepo, incidentsRepo } = createService();
			repo.findByUrl.mockResolvedValue(publishedPage());
			monitorsRepo.countByIdsAndTeamId.mockResolvedValue(0);

			await expect(service.getPublicMonitorIncidents("my-status-page", "mon-1", "2026-08-01")).rejects.toMatchObject({ status: 404 });
			expect(monitorsRepo.countByIdsAndTeamId).toHaveBeenCalledWith(["mon-1"], "team-1");
			expect(incidentsRepo.findByMonitorIdAndDate).not.toHaveBeenCalled();
		});

		it("fetches and sanitizes incidents successfully", async () => {
			const { service, repo, incidentsRepo } = createService();
			(repo.findByUrl as jest.Mock).mockResolvedValue(publishedPage());

			const mockIncident = {
				id: "inc-1",
				monitorId: "mon-1",
				teamId: "team-1",
				resolvedBy: "user-99",
				status: false,
				startTime: "2026-08-01T10:00:00Z",
				endTime: "2026-08-01T11:00:00Z",
				resolutionType: "manual" as const,
				message: "Test incident",
				createdAt: "2026-08-01T10:00:00Z",
				updatedAt: "2026-08-01T10:00:00Z",
			};
			(incidentsRepo.findByMonitorIdAndDate as jest.Mock).mockResolvedValue([mockIncident]);

			const results = await service.getPublicMonitorIncidents("my-status-page", "mon-1", "2026-08-01");

			expect(incidentsRepo.findByMonitorIdAndDate).toHaveBeenCalled();
			expect(results).toHaveLength(1);
			expect(results[0]).toHaveProperty("id", "inc-1");
			expect(results[0]).not.toHaveProperty("teamId");
			expect(results[0]).not.toHaveProperty("resolvedBy");
			expect(results[0]).not.toHaveProperty("updatedAt");
		});
	});

	describe("public maintenance windows", () => {
		const FROZEN_NOW = new Date("2026-06-01T12:00:00.000Z");

		const runWithFrozenNow = async <T>(fn: () => Promise<T>): Promise<T> => {
			jest.useFakeTimers().setSystemTime(FROZEN_NOW);
			try {
				return await fn();
			} finally {
				jest.useRealTimers();
			}
		};

		it("returns empty maintenanceWindows when none exist", async () => {
			await runWithFrozenNow(async () => {
				const { service, maintenanceWindowsRepo } = createService(true);
				const payload = await service.getPublicStatusPagePayload(makeStatusPage({ monitors: ["mon-1"] }), "latest");

				expect(maintenanceWindowsRepo.findByMonitorIds).toHaveBeenCalledWith(["mon-1"], "team-1");
				expect(payload.maintenanceWindows).toEqual([]);
			});
		});

		it("includes active one-time maintenance and strips internal metadata", async () => {
			await runWithFrozenNow(async () => {
				const { service, maintenanceWindowsRepo } = createService(true);
				(maintenanceWindowsRepo.findByMonitorIds as jest.Mock).mockResolvedValue([
					makeMaintenanceWindow({
						id: "mw-active",
						name: "Active Upgrade",
						description: "Upgrading API nodes",
						start: "2026-06-01T11:30:00.000Z",
						end: "2026-06-01T12:30:00.000Z",
						repeat: 0,
					}),
				]);

				const payload = await service.getPublicStatusPagePayload(makeStatusPage({ monitors: ["mon-1"] }), "latest");

				expect(payload.maintenanceWindows).toEqual([
					{
						id: "mw-active",
						name: "Active Upgrade",
						description: "Upgrading API nodes",
						monitorIds: ["mon-1"],
						start: "2026-06-01T11:30:00.000Z",
						end: "2026-06-01T12:30:00.000Z",
						repeat: 0,
						isActive: true,
					},
				]);
				expect(payload.maintenanceWindows[0]).not.toHaveProperty("teamId");
				expect(payload.maintenanceWindows[0]).not.toHaveProperty("createdAt");
				expect(payload.maintenanceWindows[0]).not.toHaveProperty("updatedAt");
				expect(payload.maintenanceWindows[0]).not.toHaveProperty("duration");
				expect(payload.maintenanceWindows[0]).not.toHaveProperty("durationUnit");
				expect(payload.maintenanceWindows[0]).not.toHaveProperty("active");
			});
		});

		it("includes upcoming one-time maintenance with isActive false", async () => {
			await runWithFrozenNow(async () => {
				const { service, maintenanceWindowsRepo } = createService(true);
				(maintenanceWindowsRepo.findByMonitorIds as jest.Mock).mockResolvedValue([
					makeMaintenanceWindow({
						id: "mw-upcoming",
						start: "2026-06-01T14:00:00.000Z",
						end: "2026-06-01T15:00:00.000Z",
						repeat: 0,
					}),
				]);

				const payload = await service.getPublicStatusPagePayload(makeStatusPage({ monitors: ["mon-1"] }), "latest");

				expect(payload.maintenanceWindows).toHaveLength(1);
				expect(payload.maintenanceWindows[0]).toMatchObject({
					id: "mw-upcoming",
					isActive: false,
				});
			});
		});

		it("excludes expired one-time maintenance windows", async () => {
			await runWithFrozenNow(async () => {
				const { service, maintenanceWindowsRepo } = createService(true);
				(maintenanceWindowsRepo.findByMonitorIds as jest.Mock).mockResolvedValue([
					makeMaintenanceWindow({
						id: "mw-expired",
						start: "2026-06-01T09:00:00.000Z",
						end: "2026-06-01T10:00:00.000Z",
						repeat: 0,
					}),
				]);

				const payload = await service.getPublicStatusPagePayload(makeStatusPage({ monitors: ["mon-1"] }), "latest");

				expect(payload.maintenanceWindows).toEqual([]);
			});
		});

		it("excludes paused maintenance windows even when dates span now", async () => {
			await runWithFrozenNow(async () => {
				const { service, maintenanceWindowsRepo } = createService(true);
				(maintenanceWindowsRepo.findByMonitorIds as jest.Mock).mockResolvedValue([
					makeMaintenanceWindow({
						id: "mw-paused",
						active: false,
						start: "2026-06-01T11:30:00.000Z",
						end: "2026-06-01T12:30:00.000Z",
						repeat: 0,
					}),
				]);

				const payload = await service.getPublicStatusPagePayload(makeStatusPage({ monitors: ["mon-1"] }), "latest");

				expect(payload.maintenanceWindows).toEqual([]);
			});
		});

		it("includes active recurring maintenance window preserving original start/end/repeat", async () => {
			await runWithFrozenNow(async () => {
				const { service, maintenanceWindowsRepo } = createService(true);
				// Started 2 days ago from 11:30 to 12:30 daily — active at 2026-06-01T12:00:00Z
				(maintenanceWindowsRepo.findByMonitorIds as jest.Mock).mockResolvedValue([
					makeMaintenanceWindow({
						id: "mw-rec-active",
						start: "2026-05-30T11:30:00.000Z",
						end: "2026-05-30T12:30:00.000Z",
						repeat: 86_400_000,
					}),
				]);

				const payload = await service.getPublicStatusPagePayload(makeStatusPage({ monitors: ["mon-1"] }), "latest");

				expect(payload.maintenanceWindows).toHaveLength(1);
				expect(payload.maintenanceWindows[0]).toMatchObject({
					id: "mw-rec-active",
					start: "2026-05-30T11:30:00.000Z",
					end: "2026-05-30T12:30:00.000Z",
					repeat: 86_400_000,
					isActive: true,
				});
			});
		});

		it("includes upcoming recurring maintenance window with past initial start", async () => {
			await runWithFrozenNow(async () => {
				const { service, maintenanceWindowsRepo } = createService(true);
				// Daily 14:00-15:00 starting 2 days ago — next occurrence is today at 14:00
				(maintenanceWindowsRepo.findByMonitorIds as jest.Mock).mockResolvedValue([
					makeMaintenanceWindow({
						id: "mw-rec-upcoming",
						start: "2026-05-30T14:00:00.000Z",
						end: "2026-05-30T15:00:00.000Z",
						repeat: 86_400_000,
					}),
				]);

				const payload = await service.getPublicStatusPagePayload(makeStatusPage({ monitors: ["mon-1"] }), "latest");

				expect(payload.maintenanceWindows).toHaveLength(1);
				expect(payload.maintenanceWindows[0]).toMatchObject({
					id: "mw-rec-upcoming",
					start: "2026-05-30T14:00:00.000Z",
					end: "2026-05-30T15:00:00.000Z",
					repeat: 86_400_000,
					isActive: false,
				});
			});
		});

		it("intersects mixed public and private monitor IDs", async () => {
			await runWithFrozenNow(async () => {
				const { service, maintenanceWindowsRepo } = createService(true);
				(maintenanceWindowsRepo.findByMonitorIds as jest.Mock).mockResolvedValue([
					makeMaintenanceWindow({
						id: "mw-mixed",
						monitorIds: ["mon-1", "mon-private-99"],
					}),
				]);

				const payload = await service.getPublicStatusPagePayload(makeStatusPage({ monitors: ["mon-1"] }), "latest");

				expect(payload.maintenanceWindows).toHaveLength(1);
				expect(payload.maintenanceWindows[0].monitorIds).toEqual(["mon-1"]);
			});
		});

		it("excludes maintenance windows with no publicly visible affected monitors", async () => {
			await runWithFrozenNow(async () => {
				const { service, maintenanceWindowsRepo } = createService(true);
				(maintenanceWindowsRepo.findByMonitorIds as jest.Mock).mockResolvedValue([
					makeMaintenanceWindow({
						id: "mw-private-only",
						monitorIds: ["mon-private-1", "mon-private-2"],
					}),
				]);

				const payload = await service.getPublicStatusPagePayload(makeStatusPage({ monitors: ["mon-1"] }), "latest");

				expect(payload.maintenanceWindows).toEqual([]);
			});
		});

		it("includes public maintenance windows in day-range responses", async () => {
			await runWithFrozenNow(async () => {
				const { service, maintenanceWindowsRepo } = createService(true);
				(maintenanceWindowsRepo.findByMonitorIds as jest.Mock).mockResolvedValue([
					makeMaintenanceWindow({
						id: "mw-range",
						name: "Range Maintenance",
						description: "Applies during 30d view",
						start: "2026-06-01T14:00:00.000Z",
						end: "2026-06-01T15:00:00.000Z",
						repeat: 0,
					}),
				]);

				const payload = await service.getPublicStatusPagePayload(makeStatusPage({ monitors: ["mon-1"] }), "30d");

				expect(payload.range).toBe("30d");
				expect(payload.maintenanceWindows).toEqual([
					{
						id: "mw-range",
						name: "Range Maintenance",
						description: "Applies during 30d view",
						monitorIds: ["mon-1"],
						start: "2026-06-01T14:00:00.000Z",
						end: "2026-06-01T15:00:00.000Z",
						repeat: 0,
						isActive: false,
					},
				]);
			});
		});

		it("omits description property for legacy maintenance windows without one", async () => {
			await runWithFrozenNow(async () => {
				const { service, maintenanceWindowsRepo } = createService(true);
				const legacy = makeMaintenanceWindow({
					id: "mw-legacy",
					name: "Legacy Maintenance",
				});
				delete legacy.description;
				(maintenanceWindowsRepo.findByMonitorIds as jest.Mock).mockResolvedValue([legacy]);

				const payload = await service.getPublicStatusPagePayload(makeStatusPage({ monitors: ["mon-1"] }), "latest");

				expect(payload.maintenanceWindows).toHaveLength(1);
				expect(payload.maintenanceWindows[0]).toMatchObject({
					id: "mw-legacy",
					name: "Legacy Maintenance",
				});
				expect(payload.maintenanceWindows[0]).not.toHaveProperty("description");
			});
		});

		describe("recurrence boundaries", () => {
			const DAILY = 86_400_000;
			const HOUR = 3_600_000;

			it("includes recurring window with isActive true when now equals an occurrence start", async () => {
				await runWithFrozenNow(async () => {
					const { service, maintenanceWindowsRepo } = createService(true);
					// Second occurrence starts exactly at FROZEN_NOW (2026-06-01T12:00:00.000Z)
					(maintenanceWindowsRepo.findByMonitorIds as jest.Mock).mockResolvedValue([
						makeMaintenanceWindow({
							id: "mw-exact-start",
							start: new Date(FROZEN_NOW.getTime() - DAILY).toISOString(),
							end: new Date(FROZEN_NOW.getTime() - DAILY + HOUR).toISOString(),
							repeat: DAILY,
						}),
					]);

					const payload = await service.getPublicStatusPagePayload(makeStatusPage({ monitors: ["mon-1"] }), "latest");

					expect(payload.maintenanceWindows).toHaveLength(1);
					expect(payload.maintenanceWindows[0]).toMatchObject({ id: "mw-exact-start", isActive: true });
				});
			});

			it("includes recurring window with isActive true when now equals an occurrence end", async () => {
				await runWithFrozenNow(async () => {
					const { service, maintenanceWindowsRepo } = createService(true);
					// Second occurrence ends exactly at FROZEN_NOW (2026-06-01T12:00:00.000Z)
					(maintenanceWindowsRepo.findByMonitorIds as jest.Mock).mockResolvedValue([
						makeMaintenanceWindow({
							id: "mw-exact-end",
							start: new Date(FROZEN_NOW.getTime() - DAILY - HOUR).toISOString(),
							end: new Date(FROZEN_NOW.getTime() - DAILY).toISOString(),
							repeat: DAILY,
						}),
					]);

					const payload = await service.getPublicStatusPagePayload(makeStatusPage({ monitors: ["mon-1"] }), "latest");

					expect(payload.maintenanceWindows).toHaveLength(1);
					expect(payload.maintenanceWindows[0]).toMatchObject({ id: "mw-exact-end", isActive: true });
				});
			});

			it("includes recurring window with isActive false 1ms before the next occurrence", async () => {
				await runWithFrozenNow(async () => {
					const { service, maintenanceWindowsRepo } = createService(true);
					// Next occurrence starts at FROZEN_NOW + 1ms
					(maintenanceWindowsRepo.findByMonitorIds as jest.Mock).mockResolvedValue([
						makeMaintenanceWindow({
							id: "mw-before-next",
							start: new Date(FROZEN_NOW.getTime() + 1 - DAILY).toISOString(),
							end: new Date(FROZEN_NOW.getTime() + 1 - DAILY + HOUR).toISOString(),
							repeat: DAILY,
						}),
					]);

					const payload = await service.getPublicStatusPagePayload(makeStatusPage({ monitors: ["mon-1"] }), "latest");

					expect(payload.maintenanceWindows).toHaveLength(1);
					expect(payload.maintenanceWindows[0]).toMatchObject({ id: "mw-before-next", isActive: false });
				});
			});

			it("includes recurring window with isActive false 1ms after an occurrence ends", async () => {
				await runWithFrozenNow(async () => {
					const { service, maintenanceWindowsRepo } = createService(true);
					// Second occurrence ended at FROZEN_NOW - 1ms
					(maintenanceWindowsRepo.findByMonitorIds as jest.Mock).mockResolvedValue([
						makeMaintenanceWindow({
							id: "mw-after-end",
							start: new Date(FROZEN_NOW.getTime() - 1 - DAILY - HOUR).toISOString(),
							end: new Date(FROZEN_NOW.getTime() - 1 - DAILY).toISOString(),
							repeat: DAILY,
						}),
					]);

					const payload = await service.getPublicStatusPagePayload(makeStatusPage({ monitors: ["mon-1"] }), "latest");

					expect(payload.maintenanceWindows).toHaveLength(1);
					expect(payload.maintenanceWindows[0]).toMatchObject({ id: "mw-after-end", isActive: false });
				});
			});

			it.each([
				["smaller than duration", HOUR, 2 * HOUR],
				["equal to duration", HOUR, HOUR],
			])("includes recurring window with isActive true when repeat is %s", async (_label, repeat, duration) => {
				await runWithFrozenNow(async () => {
					const { service, maintenanceWindowsRepo } = createService(true);
					(maintenanceWindowsRepo.findByMonitorIds as jest.Mock).mockResolvedValue([
						makeMaintenanceWindow({
							id: "mw-overlap",
							start: new Date(FROZEN_NOW.getTime() - 5 * HOUR).toISOString(),
							end: new Date(FROZEN_NOW.getTime() - 5 * HOUR + duration).toISOString(),
							repeat,
						}),
					]);

					const payload = await service.getPublicStatusPagePayload(makeStatusPage({ monitors: ["mon-1"] }), "latest");

					expect(payload.maintenanceWindows).toHaveLength(1);
					expect(payload.maintenanceWindows[0]).toMatchObject({ id: "mw-overlap", isActive: true });
				});
			});

			it.each([
				["zero", 0],
				["negative", -DAILY],
			])("excludes expired window when repeat is %s", async (_label, repeat) => {
				await runWithFrozenNow(async () => {
					const { service, maintenanceWindowsRepo } = createService(true);
					(maintenanceWindowsRepo.findByMonitorIds as jest.Mock).mockResolvedValue([
						makeMaintenanceWindow({
							id: "mw-expired-repeat",
							start: new Date(FROZEN_NOW.getTime() - 3 * HOUR).toISOString(),
							end: new Date(FROZEN_NOW.getTime() - 2 * HOUR).toISOString(),
							repeat,
						}),
					]);

					const payload = await service.getPublicStatusPagePayload(makeStatusPage({ monitors: ["mon-1"] }), "latest");

					expect(payload.maintenanceWindows).toEqual([]);
				});
			});
		});
	});

	describe("deleteStatusPage", () => {
		it("delegates to repository and returns deleted page", async () => {
			const { service, repo } = createService(true);

			const result = await service.deleteStatusPage("sp-1", "team-1");

			expect(repo.deleteById).toHaveBeenCalledWith("sp-1", "team-1");
			expect(result).toEqual(makeStatusPage());
		});
	});
});
