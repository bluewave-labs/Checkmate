import { describe, expect, it, jest, beforeEach } from "@jest/globals";
import { MonitorService } from "../../../src/domain/monitors/monitor.service.ts";
import type { IMaintenanceWindowsRepository } from "../../../src/domain/maintenance-windows/maintenance-window.repository.interface.ts";
import type { IChecksRepository } from "../../../src/domain/checks/check.repository.interface.ts";
import type { ICheckRollupsRepository } from "../../../src/domain/check-rollups/check-rollup.repository.interface.ts";
import type { IGeoChecksRepository } from "../../../src/domain/geo-checks/geo-check.repository.interface.ts";
import type { IDockerLogsRepository } from "../../../src/domain/docker/docker-log.repository.interface.ts";
import type { IIncidentsRepository } from "../../../src/domain/incidents/incident.repository.interface.ts";
import type { IMonitorStatsRepository } from "../../../src/domain/monitor-stats/monitor-stats.repository.interface.ts";
import type { IMonitorsRepository } from "../../../src/domain/monitors/monitor.repository.interface.ts";
import type { IStatusPagesRepository } from "../../../src/domain/status-pages/status-page-repository.interface.ts";
import type { IEncryptionService } from "../../../src/service/encryption/encryptionService.ts";
import { AppError } from "../../../src/utils/AppError.ts";
import { monitorErrors } from "../../../src/domain/monitors/monitor.errors.ts";
import { createMockLogger } from "../../helpers/createMockLogger.ts";

const createMonitorsRepositoryMock = () =>
	({
		create: jest.fn(),
		createMonitors: jest.fn(),
		findById: jest.fn(),
		findByTeamId: jest.fn(),
		findByTeamIdWithStats: jest.fn(),
		findByIds: jest.fn(),
		findMonitorCountByTeamIdAndType: jest.fn(),
		findMonitorsSummaryByTeamId: jest.fn(),
		findDashboardByTeamId: jest.fn(),
		findStatusSummariesByTeamId: jest.fn(),
		updateById: jest.fn(),
		updateNotifications: jest.fn(),
		togglePauseById: jest.fn(),
		bulkTogglePause: jest.fn(),
		deleteById: jest.fn(),
		deleteByIds: jest.fn(),
		deleteByTeamId: jest.fn(),
		findExistingHeartbeatSlugs: jest.fn(async () => []),
		findSecretsByTeamId: jest.fn(async () => []),
		findHeadersById: jest.fn(async () => []),
		findHeadersByTeamId: jest.fn(async () => []),
		findDockerTlsKeysByTeamId: jest.fn(async () => []),
	}) as unknown as IMonitorsRepository;

const createChecksRepositoryMock = () =>
	({
		findByDateRangeAndMonitorId: jest.fn(),
		findDockerContainerChecks: jest.fn(),
		findHardwareMetrics: jest.fn(),
		deleteByMonitorId: jest.fn(),
	}) as unknown as IChecksRepository;

const createCheckRollupsRepositoryMock = () =>
	({
		deleteByMonitorId: jest.fn().mockResolvedValue(0),
		findUptimeDateRange: jest.fn(),
		findHardwareMetrics: jest.fn(),
		findPageSpeedDateRange: jest.fn(),
		findDockerDateRange: jest.fn(),
		findDockerContainerChecks: jest.fn(),
		findGeoDateRange: jest.fn(),
	}) as unknown as ICheckRollupsRepository;

const createMonitorStatsRepositoryMock = () =>
	({
		findByMonitorId: jest.fn(),
		deleteByMonitorId: jest.fn(),
	}) as unknown as IMonitorStatsRepository;

const createStatusPagesRepositoryMock = () =>
	({
		removeMonitorFromStatusPages: jest.fn(),
	}) as unknown as IStatusPagesRepository;

const createGeoChecksRepositoryMock = () =>
	({
		findGroupedByMonitorIdAndDateRange: jest.fn(),
		deleteByMonitorId: jest.fn(),
	}) as unknown as IGeoChecksRepository;

const createDockerLogsRepositoryMock = () =>
	({
		findByContainerName: jest.fn(),
		deleteByMonitorId: jest.fn().mockResolvedValue(0),
	}) as unknown as IDockerLogsRepository;

const createMaintenanceWindowsRepositoryMock = () =>
	({
		removeMonitorFromMaintenanceWindows: jest.fn<() => Promise<number>>().mockResolvedValue(0),
	}) as unknown as IMaintenanceWindowsRepository;

const createIncidentsRepositoryMock = () =>
	({
		deleteByMonitorId: jest.fn(),
	}) as unknown as IIncidentsRepository;

const createJobQueueMock = () => ({
	addJob: jest.fn(),
	updateJob: jest.fn(),
	resumeJob: jest.fn(),
	pauseJob: jest.fn(),
	deleteJob: jest.fn(),
});

const createEncryptionServiceMock = (overrides: Partial<IEncryptionService> = {}) =>
	({
		isConfigured: jest.fn(() => true),
		currentKeyId: jest.fn(() => "key-1"),
		keyIdOf: jest.fn(() => "key-1"),
		needsReencryption: jest.fn(() => false),
		encrypt: jest.fn((plaintext: string) => `enc:${plaintext}`),
		decrypt: jest.fn((ciphertext: string) => ciphertext.replace(/^enc:/, "")),
		getRandomToken: jest.fn(() => "tok-1"),
		...overrides,
	}) as unknown as IEncryptionService;

const TEAM_ID = "team-1";
const MONITOR_ID = "monitor-1";
const GROUP_ID = "group-1";
const USER_ID = "user-1";

const makeMonitor = (overrides: Record<string, unknown> = {}) => ({
	id: MONITOR_ID,
	teamId: TEAM_ID,
	userId: USER_ID,
	name: "Test Monitor",
	type: "http" as const,
	url: "https://example.com",
	isActive: true,
	interval: 60000,
	recentChecks: [],
	createdAt: new Date().toISOString(),
	updatedAt: new Date().toISOString(),
	...overrides,
});

const createService = (
	overrides: {
		monitorsRepository?: IMonitorsRepository;
		checksRepository?: IChecksRepository;
		checkRollupsRepository?: ICheckRollupsRepository;
		monitorStatsRepository?: IMonitorStatsRepository;
		statusPagesRepository?: IStatusPagesRepository;
		geoChecksRepository?: IGeoChecksRepository;
		dockerLogsRepository?: IDockerLogsRepository;
		incidentsRepository?: IIncidentsRepository;
		maintenanceWindowsRepository?: IMaintenanceWindowsRepository;
		encryptionService?: IEncryptionService;
		jobQueue?: ReturnType<typeof createJobQueueMock>;
		logger?: ReturnType<typeof createMockLogger>;
		games?: Record<string, unknown>;
	} = {}
) => {
	const jobQueue = overrides.jobQueue ?? createJobQueueMock();
	const logger = overrides.logger ?? createMockLogger();
	const groupsRepository = { findById: jest.fn<() => Promise<unknown>>().mockResolvedValue({ id: GROUP_ID }) };
	const service = new MonitorService({
		scheduler: jobQueue as any,
		logger: logger as any,
		games: (overrides.games ?? { cs2: { name: "Counter-Strike 2" } }) as any,
		monitorsRepository: overrides.monitorsRepository ?? createMonitorsRepositoryMock(),
		checksRepository: overrides.checksRepository ?? createChecksRepositoryMock(),
		checkRollupsRepository: overrides.checkRollupsRepository ?? createCheckRollupsRepositoryMock(),
		geoChecksRepository: overrides.geoChecksRepository ?? createGeoChecksRepositoryMock(),
		dockerLogsRepository: overrides.dockerLogsRepository ?? createDockerLogsRepositoryMock(),
		monitorStatsRepository: overrides.monitorStatsRepository ?? createMonitorStatsRepositoryMock(),
		statusPagesRepository: overrides.statusPagesRepository ?? createStatusPagesRepositoryMock(),
		incidentsRepository: overrides.incidentsRepository ?? createIncidentsRepositoryMock(),
		maintenanceWindowsRepository: overrides.maintenanceWindowsRepository ?? createMaintenanceWindowsRepositoryMock(),
		encryptionService: overrides.encryptionService ?? createEncryptionServiceMock(),
		groupsRepository: groupsRepository as any,
	});
	return { service, jobQueue, logger, groupsRepository };
};

describe("MonitorService", () => {
	describe("a monitor's group", () => {
		it("checks on create that the group is one of the team's", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.create as jest.Mock).mockResolvedValue(makeMonitor());
			const { service, groupsRepository } = createService({ monitorsRepository });

			await service.createMonitor(TEAM_ID, USER_ID, makeMonitor({ groupId: GROUP_ID }) as any);

			expect(groupsRepository.findById).toHaveBeenCalledWith(GROUP_ID, TEAM_ID);
			expect(monitorsRepository.create).toHaveBeenCalledTimes(1);
		});

		it("does not create the monitor when the group is not the team's", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const { service, groupsRepository } = createService({ monitorsRepository });
			groupsRepository.findById.mockRejectedValue(new Error("Group not found"));

			await expect(service.createMonitor(TEAM_ID, USER_ID, makeMonitor({ groupId: GROUP_ID }) as any)).rejects.toThrow("Group not found");
			expect(monitorsRepository.create).not.toHaveBeenCalled();
		});

		it.each([null, undefined])("does not look a group up on create when groupId is %s", async (groupId) => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.create as jest.Mock).mockResolvedValue(makeMonitor());
			const { service, groupsRepository } = createService({ monitorsRepository });

			await service.createMonitor(TEAM_ID, USER_ID, makeMonitor({ groupId }) as any);

			expect(groupsRepository.findById).not.toHaveBeenCalled();
		});

		it("checks on edit that the group is one of the team's", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.updateById as jest.Mock).mockResolvedValue(makeMonitor({ groupId: GROUP_ID }));
			const { service, groupsRepository } = createService({ monitorsRepository });

			await service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: { groupId: GROUP_ID } });

			expect(groupsRepository.findById).toHaveBeenCalledWith(GROUP_ID, TEAM_ID);
			expect(monitorsRepository.updateById).toHaveBeenCalledWith(MONITOR_ID, TEAM_ID, { groupId: GROUP_ID }, expect.anything());
		});

		it("does not save the edit when the group is not the team's", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const { service, groupsRepository } = createService({ monitorsRepository });
			groupsRepository.findById.mockRejectedValue(new Error("Group not found"));

			await expect(service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: { groupId: GROUP_ID } })).rejects.toThrow("Group not found");
			expect(monitorsRepository.updateById).not.toHaveBeenCalled();
		});

		it("takes a monitor out of its group on edit without a lookup", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.updateById as jest.Mock).mockResolvedValue(makeMonitor());
			const { service, groupsRepository } = createService({ monitorsRepository });

			await service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: { groupId: null } });

			expect(groupsRepository.findById).not.toHaveBeenCalled();
			expect(monitorsRepository.updateById).toHaveBeenCalledWith(MONITOR_ID, TEAM_ID, { groupId: null }, expect.anything());
		});
	});

	describe("createMonitor", () => {
		it("creates a monitor, adds a job and returns the created document", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const monitor = makeMonitor();
			(monitorsRepository.create as jest.Mock).mockResolvedValue(monitor);
			const { service, jobQueue } = createService({ monitorsRepository });

			const result = await service.createMonitor(TEAM_ID, USER_ID, monitor as any);

			expect(monitorsRepository.create).toHaveBeenCalledWith(monitor, TEAM_ID, USER_ID);
			expect(jobQueue.addJob).toHaveBeenCalledWith(MONITOR_ID, monitor);
			expect(result).toBe(monitor);
		});

		it("flags a monitor created with a secret", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.create as jest.Mock).mockResolvedValue(makeMonitor());
			const { service } = createService({ monitorsRepository });

			await service.createMonitor(TEAM_ID, USER_ID, makeMonitor({ type: "hardware", secret: "capture-secret" }) as any);

			const [body] = (monitorsRepository.create as jest.Mock).mock.calls[0] as [Record<string, unknown>];
			expect(body.secret).toBe("capture-secret");
			expect(body.secretSet).toBe(true);
		});

		it("does not flag a monitor created with a blank secret", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.create as jest.Mock).mockResolvedValue(makeMonitor());
			const { service } = createService({ monitorsRepository });

			await service.createMonitor(TEAM_ID, USER_ID, makeMonitor({ secret: "  " }) as any);

			const [body] = (monitorsRepository.create as jest.Mock).mock.calls[0] as [Record<string, unknown>];
			expect(body.secretSet).toBe(false);
		});

		it("records the header names of a monitor created with headers", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.create as jest.Mock).mockResolvedValue(makeMonitor());
			const { service } = createService({ monitorsRepository });
			const headers = [{ key: "X-Api-Key", value: "abc" }];

			await service.createMonitor(TEAM_ID, USER_ID, makeMonitor({ headers }) as any);

			const [body] = (monitorsRepository.create as jest.Mock).mock.calls[0] as [Record<string, unknown>];
			expect(body.headers).toEqual(headers);
			expect(body.headerKeys).toEqual(["X-Api-Key"]);
		});

		it("leaves the flag alone for a monitor created without a secret", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.create as jest.Mock).mockResolvedValue(makeMonitor());
			const { service } = createService({ monitorsRepository });

			await service.createMonitor(TEAM_ID, USER_ID, makeMonitor() as any);

			const [body] = (monitorsRepository.create as jest.Mock).mock.calls[0] as [Record<string, unknown>];
			expect(body).not.toHaveProperty("secretSet");
		});

		it("strips a stray proxyId when proxyMode is not custom", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const monitor = makeMonitor();
			(monitorsRepository.create as jest.Mock).mockResolvedValue(monitor);
			const { service } = createService({ monitorsRepository });

			await service.createMonitor(TEAM_ID, USER_ID, {
				...monitor,
				proxyMode: "inherit",
				proxyId: "64b7a1f2c9e77a001a2b3c4d",
			} as any);

			const createdBody = (monitorsRepository.create as jest.Mock).mock.calls[0][0] as Record<string, unknown>;
			expect(createdBody.proxyId).toBeUndefined();
		});

		it("keeps proxyId when proxyMode is custom", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const monitor = makeMonitor();
			(monitorsRepository.create as jest.Mock).mockResolvedValue(monitor);
			const { service } = createService({ monitorsRepository });

			await service.createMonitor(TEAM_ID, USER_ID, {
				...monitor,
				proxyMode: "custom",
				proxyId: "64b7a1f2c9e77a001a2b3c4d",
			} as any);

			const createdBody = (monitorsRepository.create as jest.Mock).mock.calls[0][0] as Record<string, unknown>;
			expect(createdBody.proxyId).toBe("64b7a1f2c9e77a001a2b3c4d");
		});

		it("throws when repository returns null", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.create as jest.Mock).mockResolvedValue(null);
			const { service } = createService({ monitorsRepository });

			await expect(service.createMonitor(TEAM_ID, USER_ID, {} as any)).rejects.toThrow("Failed to create monitor");
		});
	});

	describe("createMonitors", () => {
		it("creates multiple monitors and adds jobs for each", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const monitors = [makeMonitor({ id: "m1" }), makeMonitor({ id: "m2" })];
			(monitorsRepository.createMonitors as jest.Mock).mockResolvedValue(monitors);
			const { service, jobQueue } = createService({ monitorsRepository });

			const result = await service.createMonitors(monitors as any);

			expect(result).toHaveLength(2);
			expect(jobQueue.addJob).toHaveBeenCalledTimes(2);
		});

		it("flags each monitor that carries a secret", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.createMonitors as jest.Mock).mockResolvedValue([makeMonitor()]);
			const { service } = createService({ monitorsRepository });

			await service.createMonitors([makeMonitor({ id: "m1", secret: "capture-secret" }), makeMonitor({ id: "m2" })] as any);

			const [created] = (monitorsRepository.createMonitors as jest.Mock).mock.calls[0] as [Record<string, unknown>[]];
			expect(created[0].secretSet).toBe(true);
			expect(created[1]).not.toHaveProperty("secretSet");
		});

		it("throws when repository returns empty array", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.createMonitors as jest.Mock).mockResolvedValue([]);
			const { service } = createService({ monitorsRepository });

			await expect(service.createMonitors([makeMonitor()] as any)).rejects.toThrow("Failed to create monitors");
		});

		it("throws when repository returns null", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.createMonitors as jest.Mock).mockResolvedValue(null);
			const { service } = createService({ monitorsRepository });

			await expect(service.createMonitors([makeMonitor()] as any)).rejects.toThrow("Failed to create monitors");
		});
	});

	describe("addDemoMonitors", () => {
		it("creates demo monitors from JSON data and adds jobs", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const demoMonitors = [makeMonitor({ id: "d1", name: "Google" }), makeMonitor({ id: "d2", name: "Facebook" })];
			(monitorsRepository.createMonitors as jest.Mock).mockResolvedValue(demoMonitors);
			const { service, jobQueue } = createService({ monitorsRepository });

			const result = await service.addDemoMonitors({ userId: USER_ID, teamId: TEAM_ID });

			expect(result).toHaveLength(2);
			expect(monitorsRepository.createMonitors).toHaveBeenCalledTimes(1);
			const callArg = (monitorsRepository.createMonitors as jest.Mock).mock.calls[0]![0] as any[];
			expect(callArg[0]).toMatchObject({ userId: USER_ID, teamId: TEAM_ID, type: "http", interval: 60000 });
			expect(jobQueue.addJob).toHaveBeenCalledTimes(2);
		});
	});

	describe("getUptimeDetailsById", () => {
		it("returns monitorData and monitorStats for an http monitor", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const monitorStatsRepository = createMonitorStatsRepositoryMock();
			const monitor = makeMonitor();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(monitor);
			(checksRepository.findByDateRangeAndMonitorId as jest.Mock).mockResolvedValue({
				monitorType: "http",
				groupedChecks: [{ _id: "2024-01-01", avgResponseTime: 100, totalChecks: 2 }],
				groupedUpChecks: [{ _id: "2024-01-01", totalChecks: 2, avgResponseTime: 90 }],
				groupedDownChecks: [{ _id: "2024-01-01", totalChecks: 0, avgResponseTime: 0 }],
				uptimePercentage: 0.99,
				avgResponseTime: 95,
			});
			(monitorStatsRepository.findByMonitorId as jest.Mock).mockResolvedValue({ monitorId: MONITOR_ID });

			const { service } = createService({ monitorsRepository, checksRepository, monitorStatsRepository });
			const result = await service.getUptimeDetailsById({ teamId: TEAM_ID, monitorId: MONITOR_ID, dateRange: "recent" });

			expect(result).toHaveProperty("monitorData");
			expect(result).toHaveProperty("monitorStats");
			expect(result.monitorData.monitor).toMatchObject({ id: MONITOR_ID });
		});

		it("supports all uptime monitor types: ping, port, game, grpc, websocket, dns, heartbeat", async () => {
			for (const monitorType of ["ping", "port", "game", "grpc", "websocket", "dns", "heartbeat"] as const) {
				const monitorsRepository = createMonitorsRepositoryMock();
				const checkRollupsRepository = createCheckRollupsRepositoryMock();
				const monitorStatsRepository = createMonitorStatsRepositoryMock();
				const monitor = makeMonitor({ type: monitorType });
				(monitorsRepository.findById as jest.Mock).mockResolvedValue(monitor);
				(checkRollupsRepository.findUptimeDateRange as jest.Mock).mockResolvedValue({
					monitorType,
					groupedChecks: [],
					groupedUpChecks: [],
					groupedDownChecks: [],
					uptimePercentage: 1,
					avgResponseTime: 50,
				});
				(monitorStatsRepository.findByMonitorId as jest.Mock).mockResolvedValue(null);

				const { service } = createService({ monitorsRepository, checkRollupsRepository, monitorStatsRepository });
				const result = await service.getUptimeDetailsById({ teamId: TEAM_ID, monitorId: MONITOR_ID, dateRange: "week" });
				expect(result.monitorData.monitor.type).toBe(monitorType);
			}
		});

		// Stats only exist once the first check is evaluated; a new heartbeat waits for its first ping
		it("returns null stats for a monitor with no evaluated checks yet", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const monitorStatsRepository = createMonitorStatsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor({ type: "heartbeat" }));
			(checksRepository.findByDateRangeAndMonitorId as jest.Mock).mockResolvedValue({
				monitorType: "heartbeat",
				groupedChecks: [],
				groupedUpChecks: [],
				groupedDownChecks: [],
				uptimePercentage: 0,
				avgResponseTime: 0,
			});
			(monitorStatsRepository.findByMonitorId as jest.Mock).mockResolvedValue(null);
			const { service } = createService({ monitorsRepository, checksRepository, monitorStatsRepository });

			const result = await service.getUptimeDetailsById({ teamId: TEAM_ID, monitorId: MONITOR_ID, dateRange: "recent" });

			expect(result.monitorStats).toBeNull();
			expect(result.monitorData.monitor.type).toBe("heartbeat");
		});

		it("throws 404 when monitor not found", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(null);
			const { service } = createService({ monitorsRepository });

			await expect(service.getUptimeDetailsById({ teamId: TEAM_ID, monitorId: "missing", dateRange: "recent" })).rejects.toThrow(
				"Monitor with ID missing not found."
			);
		});

		it("throws 400 for unsupported monitor type (hardware)", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const monitorStatsRepository = createMonitorStatsRepositoryMock();
			const monitor = makeMonitor({ type: "hardware" });
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(monitor);
			(checksRepository.findByDateRangeAndMonitorId as jest.Mock).mockResolvedValue({
				monitorType: "hardware",
				groupedChecks: [],
				groupedUpChecks: [],
				groupedDownChecks: [],
				uptimePercentage: 0,
				avgResponseTime: 0,
			});
			(monitorStatsRepository.findByMonitorId as jest.Mock).mockResolvedValue(null);

			const { service } = createService({ monitorsRepository, checksRepository, monitorStatsRepository });
			await expect(service.getUptimeDetailsById({ teamId: TEAM_ID, monitorId: MONITOR_ID, dateRange: "recent" })).rejects.toThrow(
				"monitors are not supported for uptime details"
			);
			expect(checksRepository.findByDateRangeAndMonitorId).not.toHaveBeenCalled();
		});

		it("throws 400 for unsupported monitor type (pagespeed)", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const monitorStatsRepository = createMonitorStatsRepositoryMock();
			const monitor = makeMonitor({ type: "pagespeed" });
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(monitor);
			(checksRepository.findByDateRangeAndMonitorId as jest.Mock).mockResolvedValue({
				monitorType: "pagespeed",
				groupedChecks: [],
				groupedUpChecks: [],
				groupedDownChecks: [],
				uptimePercentage: 0,
				avgResponseTime: 0,
			});
			(monitorStatsRepository.findByMonitorId as jest.Mock).mockResolvedValue(null);

			const { service } = createService({ monitorsRepository, checksRepository, monitorStatsRepository });
			await expect(service.getUptimeDetailsById({ teamId: TEAM_ID, monitorId: MONITOR_ID, dateRange: "week" })).rejects.toThrow(
				"monitors are not supported for uptime details"
			);
		});

		it("throws 400 for unsupported monitor type (docker)", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const monitorStatsRepository = createMonitorStatsRepositoryMock();
			const monitor = makeMonitor({ type: "docker" });
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(monitor);
			(checksRepository.findByDateRangeAndMonitorId as jest.Mock).mockResolvedValue({
				monitorType: "docker",
				aggregateData: { totalChecks: 0 },
				upChecks: { totalChecks: 0 },
				aggregate: [],
				latest: null,
			});
			(monitorStatsRepository.findByMonitorId as jest.Mock).mockResolvedValue(null);

			const { service } = createService({ monitorsRepository, checksRepository, monitorStatsRepository });
			await expect(service.getUptimeDetailsById({ teamId: TEAM_ID, monitorId: MONITOR_ID, dateRange: "recent" })).rejects.toThrow(
				"monitors are not supported for uptime details"
			);
		});

		const uptimeChecksResult = {
			monitorType: "http",
			groupedChecks: [],
			groupedUpChecks: [],
			groupedDownChecks: [],
			uptimePercentage: 1,
			avgResponseTime: 50,
		};

		const setupRouting = () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const checkRollupsRepository = createCheckRollupsRepositoryMock();
			const monitorStatsRepository = createMonitorStatsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor());
			(checksRepository.findByDateRangeAndMonitorId as jest.Mock).mockResolvedValue(uptimeChecksResult);
			(checkRollupsRepository.findUptimeDateRange as jest.Mock).mockResolvedValue(uptimeChecksResult);
			(monitorStatsRepository.findByMonitorId as jest.Mock).mockResolvedValue(null);
			const { service } = createService({ monitorsRepository, checksRepository, checkRollupsRepository, monitorStatsRepository });
			return { service, checksRepository, checkRollupsRepository };
		};

		it.each(["recent", "hour", "day"] as const)("reads raw checks for the %s range", async (dateRange) => {
			const { service, checksRepository, checkRollupsRepository } = setupRouting();

			await service.getUptimeDetailsById({ teamId: TEAM_ID, monitorId: MONITOR_ID, dateRange });

			expect(checksRepository.findByDateRangeAndMonitorId).toHaveBeenCalledWith(MONITOR_ID, dateRange, { type: "http" });
			expect(checkRollupsRepository.findUptimeDateRange).not.toHaveBeenCalled();
		});

		it.each(["week", "month", "year", "all"] as const)("reads rollups for the %s range", async (dateRange) => {
			const { service, checksRepository, checkRollupsRepository } = setupRouting();

			const result = await service.getUptimeDetailsById({ teamId: TEAM_ID, monitorId: MONITOR_ID, dateRange });

			expect(checkRollupsRepository.findUptimeDateRange).toHaveBeenCalledWith(MONITOR_ID, "http", dateRange);
			expect(checksRepository.findByDateRangeAndMonitorId).not.toHaveBeenCalled();
			expect(result.monitorData.groupedUptimePercentage).toBe(1);
			expect(result.monitorData.groupedAvgResponseTime).toBe(50);
		});
	});

	describe("getDockerDetailsById", () => {
		it("returns docker details for a docker monitor", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const monitorStatsRepository = createMonitorStatsRepositoryMock();
			const monitor = makeMonitor({ type: "docker" });
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(monitor);
			(checksRepository.findByDateRangeAndMonitorId as jest.Mock).mockResolvedValue({
				monitorType: "docker",
				aggregateData: { totalChecks: 10 },
				upChecks: { totalChecks: 9 },
				aggregate: [{ _id: "2024-01-01T00:00:00Z", avgResponseTime: 12, upCount: 9, totalCount: 10, avgRunning: 3, avgTotal: 4, avgUnhealthy: 0 }],
				latest: {
					containers: [],
					summary: { total: 4, running: 3, stopped: 1, unhealthy: 0 },
					checkedAt: "2024-01-01T00:00:00Z",
				},
			});
			(monitorStatsRepository.findByMonitorId as jest.Mock).mockResolvedValue({ monitorId: MONITOR_ID });

			const { service } = createService({ monitorsRepository, checksRepository, monitorStatsRepository });
			const result = await service.getDockerDetailsById({ teamId: TEAM_ID, monitorId: MONITOR_ID, dateRange: "recent" });

			expect(result.monitor).toMatchObject({ id: MONITOR_ID });
			expect(result.stats).toHaveProperty("aggregateData");
			expect(result.stats).toHaveProperty("upChecks");
			expect(result.stats).toHaveProperty("aggregate");
			expect(result.stats).toHaveProperty("latest");
			expect(result.stats.latest?.summary).toMatchObject({ total: 4, running: 3, stopped: 1, unhealthy: 0 });
			expect(result.monitorStats).toMatchObject({ monitorId: MONITOR_ID });
		});

		it("throws 404 when monitor not found", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(null);
			const { service } = createService({ monitorsRepository });

			await expect(service.getDockerDetailsById({ teamId: TEAM_ID, monitorId: "missing", dateRange: "recent" })).rejects.toThrow(
				"Monitor with ID missing not found."
			);
		});

		it("throws 400 when monitor type is not docker", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const monitor = makeMonitor({ type: "http" });
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(monitor);
			const { service } = createService({ monitorsRepository });

			await expect(service.getDockerDetailsById({ teamId: TEAM_ID, monitorId: MONITOR_ID, dateRange: "recent" })).rejects.toThrow(
				"monitors are not supported for docker details"
			);
		});

		it("throws 500 when checksData monitorType is not docker", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const monitor = makeMonitor({ type: "docker" });
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(monitor);
			(checksRepository.findByDateRangeAndMonitorId as jest.Mock).mockResolvedValue({ monitorType: "http" });
			const { service } = createService({ monitorsRepository, checksRepository });

			await expect(service.getDockerDetailsById({ teamId: TEAM_ID, monitorId: MONITOR_ID, dateRange: "recent" })).rejects.toThrow(
				"Unable to load docker stats for this monitor"
			);
		});
		const setupDockerRouting = () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const checkRollupsRepository = createCheckRollupsRepositoryMock();
			const monitorStatsRepository = createMonitorStatsRepositoryMock();
			const dockerChecks = {
				monitorType: "docker",
				aggregateData: { totalChecks: 3 },
				upChecks: { totalChecks: 2 },
				aggregate: [],
				latest: null,
			};
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor({ type: "docker" }));
			(checksRepository.findByDateRangeAndMonitorId as jest.Mock).mockResolvedValue(dockerChecks);
			(checkRollupsRepository.findDockerDateRange as jest.Mock).mockResolvedValue(dockerChecks);
			(monitorStatsRepository.findByMonitorId as jest.Mock).mockResolvedValue(null);
			const { service } = createService({ monitorsRepository, checksRepository, checkRollupsRepository, monitorStatsRepository });
			return { service, checksRepository, checkRollupsRepository };
		};

		it.each(["recent", "hour", "day"] as const)("reads raw checks for the %s range", async (dateRange) => {
			const { service, checksRepository, checkRollupsRepository } = setupDockerRouting();

			await service.getDockerDetailsById({ teamId: TEAM_ID, monitorId: MONITOR_ID, dateRange });

			expect(checksRepository.findByDateRangeAndMonitorId).toHaveBeenCalledWith(MONITOR_ID, dateRange, { type: "docker" });
			expect(checkRollupsRepository.findDockerDateRange).not.toHaveBeenCalled();
		});

		it.each(["week", "month", "year", "all"] as const)("reads rollups for the %s range", async (dateRange) => {
			const { service, checksRepository, checkRollupsRepository } = setupDockerRouting();

			const result = await service.getDockerDetailsById({ teamId: TEAM_ID, monitorId: MONITOR_ID, dateRange });

			expect(checkRollupsRepository.findDockerDateRange).toHaveBeenCalledWith(MONITOR_ID, dateRange);
			expect(checksRepository.findByDateRangeAndMonitorId).not.toHaveBeenCalled();
			expect(result.stats.aggregateData.totalChecks).toBe(3);
		});
	});

	describe("getDockerContainerByName", () => {
		const makeBucket = (overrides: Partial<Record<string, number | string | null>> = {}) => ({
			_id: "2024-01-01T00:00:00Z",
			avgCpuPct: 12.5,
			avgMemoryUsedBytes: 1024,
			avgMemoryPct: 50,
			minRestartCount: 0,
			maxRestartCount: 0,
			...overrides,
		});

		it("returns container details for a docker monitor", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const monitor = makeMonitor({ type: "docker" });
			const container = { id: "abc", name: "checkmate-mongo", image: "mongo:8.0", state: "running", status: "Up 3 hours", health: "healthy" };
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(monitor);
			(checksRepository.findDockerContainerChecks as jest.Mock).mockResolvedValue({
				aggregate: [makeBucket()],
				latest: { container, checkedAt: "2024-01-01T00:00:00Z" },
			});

			const { service } = createService({ monitorsRepository, checksRepository });
			const result = await service.getDockerContainerByName({
				teamId: TEAM_ID,
				monitorId: MONITOR_ID,
				containerName: "checkmate-mongo",
				dateRange: "recent",
			});

			expect(checksRepository.findDockerContainerChecks).toHaveBeenCalledWith(MONITOR_ID, "checkmate-mongo", "recent");
			expect(result.monitor).toMatchObject({ id: MONITOR_ID });
			expect(result.stats.latest?.container).toMatchObject({ name: "checkmate-mongo" });
			expect(result.stats.restartsInRange).toBe(0);
		});

		it("sums restarts within and between buckets", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor({ type: "docker" }));
			(checksRepository.findDockerContainerChecks as jest.Mock).mockResolvedValue({
				aggregate: [
					makeBucket({ _id: "01", minRestartCount: 0, maxRestartCount: 2 }),
					makeBucket({ _id: "02", minRestartCount: 3, maxRestartCount: 3 }),
					makeBucket({ _id: "03", minRestartCount: null, maxRestartCount: null }),
					makeBucket({ _id: "04", minRestartCount: 3, maxRestartCount: 4 }),
				],
				latest: null,
			});

			const { service } = createService({ monitorsRepository, checksRepository });
			const result = await service.getDockerContainerByName({
				teamId: TEAM_ID,
				monitorId: MONITOR_ID,
				containerName: "checkmate-mongo",
				dateRange: "day",
			});

			// 2 within bucket 01, +1 between 01 and 02, +1 within 04 (null bucket skipped)
			expect(result.stats.restartsInRange).toBe(4);
		});

		it("counts a restart-count drop as a recreate", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor({ type: "docker" }));
			(checksRepository.findDockerContainerChecks as jest.Mock).mockResolvedValue({
				aggregate: [
					makeBucket({ _id: "01", minRestartCount: 5, maxRestartCount: 5 }),
					makeBucket({ _id: "02", minRestartCount: 1, maxRestartCount: 1 }),
				],
				latest: null,
			});

			const { service } = createService({ monitorsRepository, checksRepository });
			const result = await service.getDockerContainerByName({
				teamId: TEAM_ID,
				monitorId: MONITOR_ID,
				containerName: "checkmate-mongo",
				dateRange: "day",
			});

			// counter dropped 5 -> 1: the recreate itself plus the 1 restart the new counter shows
			expect(result.stats.restartsInRange).toBe(2);
		});

		it("throws 404 when monitor not found", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(null);
			const { service } = createService({ monitorsRepository });

			await expect(
				service.getDockerContainerByName({ teamId: TEAM_ID, monitorId: "missing", containerName: "checkmate-mongo", dateRange: "recent" })
			).rejects.toThrow("Monitor with ID missing not found.");
		});

		it("throws 400 when monitor type is not docker", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor({ type: "http" }));
			const { service } = createService({ monitorsRepository });

			await expect(
				service.getDockerContainerByName({ teamId: TEAM_ID, monitorId: MONITOR_ID, containerName: "checkmate-mongo", dateRange: "recent" })
			).rejects.toThrow("monitors are not supported for docker container details");
		});

		const setupContainerRouting = () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const checkRollupsRepository = createCheckRollupsRepositoryMock();
			const containerChecks = { aggregate: [makeBucket({ _id: "01", minRestartCount: 1, maxRestartCount: 4 })], latest: null };
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor({ type: "docker" }));
			(checksRepository.findDockerContainerChecks as jest.Mock).mockResolvedValue(containerChecks);
			(checkRollupsRepository.findDockerContainerChecks as jest.Mock).mockResolvedValue(containerChecks);
			const { service } = createService({ monitorsRepository, checksRepository, checkRollupsRepository });
			return { service, checksRepository, checkRollupsRepository };
		};

		it.each(["recent", "hour", "day"] as const)("reads raw checks for the %s range", async (dateRange) => {
			const { service, checksRepository, checkRollupsRepository } = setupContainerRouting();

			await service.getDockerContainerByName({ teamId: TEAM_ID, monitorId: MONITOR_ID, containerName: "web", dateRange });

			expect(checksRepository.findDockerContainerChecks).toHaveBeenCalledWith(MONITOR_ID, "web", dateRange);
			expect(checkRollupsRepository.findDockerContainerChecks).not.toHaveBeenCalled();
		});

		it.each(["week", "month", "year", "all"] as const)("reads rollups for the %s range and still counts restarts", async (dateRange) => {
			const { service, checksRepository, checkRollupsRepository } = setupContainerRouting();

			const result = await service.getDockerContainerByName({ teamId: TEAM_ID, monitorId: MONITOR_ID, containerName: "web", dateRange });

			expect(checkRollupsRepository.findDockerContainerChecks).toHaveBeenCalledWith(MONITOR_ID, "web", dateRange);
			expect(checksRepository.findDockerContainerChecks).not.toHaveBeenCalled();
			expect(result.stats.restartsInRange).toBe(3);
		});
	});

	describe("getDockerContainerLogs", () => {
		it("throws 404 when the monitor is not found", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(null);
			const { service } = createService({ monitorsRepository });

			await expect(service.getDockerContainerLogs({ teamId: TEAM_ID, monitorId: "missing", containerName: "web", limit: 20 })).rejects.toThrow(
				"Monitor with ID missing not found"
			);
		});

		it("throws 400 for a non-docker monitor", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor({ type: "http" }));
			const { service } = createService({ monitorsRepository });

			await expect(service.getDockerContainerLogs({ teamId: TEAM_ID, monitorId: MONITOR_ID, containerName: "web", limit: 20 })).rejects.toThrow(
				"monitors are not supported for docker container logs"
			);
		});

		it("passes pagination through and returns the last checkedAt as a full-page cursor", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const dockerLogsRepository = createDockerLogsRepositoryMock();
			const before = new Date("2026-01-02T00:00:00.000Z");
			const logs = [{ checkedAt: "2026-01-01T02:00:00.000Z" }, { checkedAt: "2026-01-01T01:00:00.000Z" }];
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor({ type: "docker" }));
			(dockerLogsRepository.findByContainerName as jest.Mock).mockResolvedValue(logs);
			const { service } = createService({ monitorsRepository, dockerLogsRepository });

			const result = await service.getDockerContainerLogs({
				teamId: TEAM_ID,
				monitorId: MONITOR_ID,
				containerName: "web",
				before,
				limit: 2,
			});

			expect(dockerLogsRepository.findByContainerName).toHaveBeenCalledWith({ monitorId: MONITOR_ID, containerName: "web", before, limit: 2 });
			expect(result.nextCursor).toBe("2026-01-01T01:00:00.000Z");
		});

		it("returns a null cursor for a short page", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const dockerLogsRepository = createDockerLogsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor({ type: "docker" }));
			(dockerLogsRepository.findByContainerName as jest.Mock).mockResolvedValue([{ checkedAt: "2026-01-01T01:00:00.000Z" }]);
			const { service } = createService({ monitorsRepository, dockerLogsRepository });

			const result = await service.getDockerContainerLogs({ teamId: TEAM_ID, monitorId: MONITOR_ID, containerName: "web", limit: 2 });

			expect(result.nextCursor).toBeNull();
		});

		it("passes after through and returns a null cursor even for a full page", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const dockerLogsRepository = createDockerLogsRepositoryMock();
			const after = new Date("2026-01-01T00:00:00.000Z");
			const logs = [{ checkedAt: "2026-01-01T02:00:00.000Z" }, { checkedAt: "2026-01-01T01:00:00.000Z" }];
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor({ type: "docker" }));
			(dockerLogsRepository.findByContainerName as jest.Mock).mockResolvedValue(logs);
			const { service } = createService({ monitorsRepository, dockerLogsRepository });

			const result = await service.getDockerContainerLogs({
				teamId: TEAM_ID,
				monitorId: MONITOR_ID,
				containerName: "web",
				after,
				limit: 2,
			});

			expect(dockerLogsRepository.findByContainerName).toHaveBeenCalledWith({ monitorId: MONITOR_ID, containerName: "web", after, limit: 2 });
			expect(result.logs).toBe(logs);
			expect(result.nextCursor).toBeNull();
		});
	});

	describe("getHardwareMetricsById", () => {
		const hardwareMetrics = {
			checks: { total: 10, up: 9 },
			latest: null,
			buckets: [
				{
					bucketDate: "2026-01-01T00:00:00Z",
					cpu: { usage: 0.5, currentFrequency: 4000, temperature: [40] },
					memory: { usedBytes: 400, availableBytes: 600, usage: 0.4 },
				},
			],
			disks: [],
			interfaces: [],
			raid: [],
		};

		it("returns the metrics with the monitor and its stats", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const monitorStatsRepository = createMonitorStatsRepositoryMock();
			const monitor = makeMonitor({ type: "hardware" });
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(monitor);
			(checksRepository.findHardwareMetrics as jest.Mock).mockResolvedValue(hardwareMetrics);
			(monitorStatsRepository.findByMonitorId as jest.Mock).mockResolvedValue({ monitorId: MONITOR_ID });
			const { service } = createService({ monitorsRepository, checksRepository, monitorStatsRepository });

			const result = await service.getHardwareMetricsById({ teamId: TEAM_ID, monitorId: MONITOR_ID, dateRange: "recent" });

			expect(checksRepository.findHardwareMetrics).toHaveBeenCalledWith(MONITOR_ID, "recent", monitor.interval);
			expect(result).toEqual({ ...hardwareMetrics, monitor, monitorStats: { monitorId: MONITOR_ID } });
		});

		it.each(["week", "month", "year", "all"] as const)("reads the %s range from rollups", async (dateRange) => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const checkRollupsRepository = createCheckRollupsRepositoryMock();
			const monitor = makeMonitor({ type: "hardware" });
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(monitor);
			(checkRollupsRepository.findHardwareMetrics as jest.Mock).mockResolvedValue(hardwareMetrics);
			const { service } = createService({ monitorsRepository, checksRepository, checkRollupsRepository });

			const result = await service.getHardwareMetricsById({ teamId: TEAM_ID, monitorId: MONITOR_ID, dateRange });

			expect(checkRollupsRepository.findHardwareMetrics).toHaveBeenCalledWith(MONITOR_ID, dateRange, monitor.interval);
			expect(checksRepository.findHardwareMetrics).not.toHaveBeenCalled();
			expect(result.buckets).toEqual(hardwareMetrics.buckets);
		});

		it.each(["recent", "hour", "day"] as const)("reads the %s range from raw checks", async (dateRange) => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const checkRollupsRepository = createCheckRollupsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor({ type: "hardware" }));
			(checksRepository.findHardwareMetrics as jest.Mock).mockResolvedValue(hardwareMetrics);
			const { service } = createService({ monitorsRepository, checksRepository, checkRollupsRepository });

			await service.getHardwareMetricsById({ teamId: TEAM_ID, monitorId: MONITOR_ID, dateRange });

			expect(checksRepository.findHardwareMetrics).toHaveBeenCalled();
			expect(checkRollupsRepository.findHardwareMetrics).not.toHaveBeenCalled();
		});

		it("returns null stats for a monitor with no evaluated checks yet", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const monitorStatsRepository = createMonitorStatsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor({ type: "hardware" }));
			(checksRepository.findHardwareMetrics as jest.Mock).mockResolvedValue({
				checks: { total: 0, up: 0 },
				latest: null,
				buckets: [],
				disks: [],
				interfaces: [],
				raid: [],
			});
			(monitorStatsRepository.findByMonitorId as jest.Mock).mockResolvedValue(null);
			const { service } = createService({ monitorsRepository, checksRepository, monitorStatsRepository });

			const result = await service.getHardwareMetricsById({ teamId: TEAM_ID, monitorId: MONITOR_ID, dateRange: "recent" });

			expect(result.monitorStats).toBeNull();
			expect(result.buckets).toEqual([]);
		});

		it("throws 404 when monitor not found", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(null);
			const { service } = createService({ monitorsRepository });

			await expect(service.getHardwareMetricsById({ teamId: TEAM_ID, monitorId: "missing", dateRange: "recent" })).rejects.toThrow(
				"Monitor with ID missing not found."
			);
		});

		it("throws 400 when monitor type is not hardware", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor({ type: "http" }));
			const { service } = createService({ monitorsRepository, checksRepository });

			await expect(service.getHardwareMetricsById({ teamId: TEAM_ID, monitorId: MONITOR_ID, dateRange: "recent" })).rejects.toThrow(
				"monitors are not supported for hardware metrics"
			);
			expect(checksRepository.findHardwareMetrics).not.toHaveBeenCalled();
		});
	});

	describe("getPageSpeedDetailsById", () => {
		it("returns pagespeed details for a pagespeed monitor", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const monitorStatsRepository = createMonitorStatsRepositoryMock();
			const monitor = makeMonitor({ type: "pagespeed" });
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(monitor);
			(checksRepository.findByDateRangeAndMonitorId as jest.Mock).mockResolvedValue({
				monitorType: "pagespeed",
				groupedChecks: [{ _id: "2024-01-01", performance: 95 }],
			});
			(monitorStatsRepository.findByMonitorId as jest.Mock).mockResolvedValue({ monitorId: MONITOR_ID });

			const { service } = createService({ monitorsRepository, checksRepository, monitorStatsRepository });
			const result = await service.getPageSpeedDetailsById({ teamId: TEAM_ID, monitorId: MONITOR_ID, dateRange: "recent" });

			expect(result.monitorData.monitor).toMatchObject({ id: MONITOR_ID });
			expect(result.monitorData.groupedChecks).toHaveLength(1);
			expect(result.monitorStats).toMatchObject({ monitorId: MONITOR_ID });
		});

		it("throws 404 when monitor not found", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(null);
			const { service } = createService({ monitorsRepository });

			await expect(service.getPageSpeedDetailsById({ teamId: TEAM_ID, monitorId: "missing", dateRange: "recent" })).rejects.toThrow(
				"Monitor with ID missing not found."
			);
		});

		it("throws 400 when monitor type is not pagespeed", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const monitor = makeMonitor({ type: "http" });
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(monitor);
			const { service } = createService({ monitorsRepository });

			await expect(service.getPageSpeedDetailsById({ teamId: TEAM_ID, monitorId: MONITOR_ID, dateRange: "recent" })).rejects.toThrow(
				"monitors are not supported for pagespeed details"
			);
		});

		it("throws 500 when checksData monitorType is not pagespeed", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const monitor = makeMonitor({ type: "pagespeed" });
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(monitor);
			(checksRepository.findByDateRangeAndMonitorId as jest.Mock).mockResolvedValue({ monitorType: "http" });
			const { service } = createService({ monitorsRepository, checksRepository });

			await expect(service.getPageSpeedDetailsById({ teamId: TEAM_ID, monitorId: MONITOR_ID, dateRange: "recent" })).rejects.toThrow(
				"Unable to load pagespeed stats for this monitor"
			);
		});

		const setupPageSpeedRouting = () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const checkRollupsRepository = createCheckRollupsRepositoryMock();
			const monitorStatsRepository = createMonitorStatsRepositoryMock();
			const pageSpeedChecks = { monitorType: "pagespeed", groupedChecks: [{ bucketDate: "2024-01-01", performance: 95 }] };
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor({ type: "pagespeed" }));
			(checksRepository.findByDateRangeAndMonitorId as jest.Mock).mockResolvedValue(pageSpeedChecks);
			(checkRollupsRepository.findPageSpeedDateRange as jest.Mock).mockResolvedValue(pageSpeedChecks);
			(monitorStatsRepository.findByMonitorId as jest.Mock).mockResolvedValue(null);
			const { service } = createService({ monitorsRepository, checksRepository, checkRollupsRepository, monitorStatsRepository });
			return { service, checksRepository, checkRollupsRepository };
		};

		it.each(["recent", "hour", "day"] as const)("reads raw checks for the %s range", async (dateRange) => {
			const { service, checksRepository, checkRollupsRepository } = setupPageSpeedRouting();

			await service.getPageSpeedDetailsById({ teamId: TEAM_ID, monitorId: MONITOR_ID, dateRange });

			expect(checksRepository.findByDateRangeAndMonitorId).toHaveBeenCalledWith(MONITOR_ID, dateRange, { type: "pagespeed" });
			expect(checkRollupsRepository.findPageSpeedDateRange).not.toHaveBeenCalled();
		});

		it.each(["week", "month", "year", "all"] as const)("reads rollups for the %s range", async (dateRange) => {
			const { service, checksRepository, checkRollupsRepository } = setupPageSpeedRouting();

			const result = await service.getPageSpeedDetailsById({ teamId: TEAM_ID, monitorId: MONITOR_ID, dateRange });

			expect(checkRollupsRepository.findPageSpeedDateRange).toHaveBeenCalledWith(MONITOR_ID, dateRange);
			expect(checksRepository.findByDateRangeAndMonitorId).not.toHaveBeenCalled();
			expect(result.monitorData.groupedChecks).toHaveLength(1);
		});
	});

	describe("getGeoChecksByMonitorId", () => {
		it("throws 404 when monitor not found", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(null);
			const { service } = createService({ monitorsRepository });

			await expect(service.getGeoChecksByMonitorId({ teamId: TEAM_ID, monitorId: "missing", dateRange: "recent" })).rejects.toThrow(
				"Monitor with ID missing not found."
			);
		});

		it("returns empty when monitor type does not support geo checks", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const monitor = makeMonitor({ type: "hardware", geoCheckEnabled: true });
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(monitor);
			const { service } = createService({ monitorsRepository });

			const result = await service.getGeoChecksByMonitorId({ teamId: TEAM_ID, monitorId: MONITOR_ID, dateRange: "recent" });
			expect(result).toEqual({ groupedGeoChecks: [] });
		});

		it("returns empty when geoCheckEnabled is false", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const monitor = makeMonitor({ type: "http", geoCheckEnabled: false });
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(monitor);
			const { service } = createService({ monitorsRepository });

			const result = await service.getGeoChecksByMonitorId({ teamId: TEAM_ID, monitorId: MONITOR_ID, dateRange: "recent" });
			expect(result).toEqual({ groupedGeoChecks: [] });
		});

		it("returns empty when geoCheckEnabled is undefined", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const monitor = makeMonitor({ type: "http", geoCheckEnabled: undefined });
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(monitor);
			const { service } = createService({ monitorsRepository });

			const result = await service.getGeoChecksByMonitorId({ teamId: TEAM_ID, monitorId: MONITOR_ID, dateRange: "recent" });
			expect(result).toEqual({ groupedGeoChecks: [] });
		});

		it("returns grouped geo checks when supported and enabled", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const geoChecksRepository = createGeoChecksRepositoryMock();
			const monitor = makeMonitor({ type: "http", geoCheckEnabled: true });
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(monitor);
			const geoData = [{ continent: "NA", avgResponseTime: 50, totalChecks: 5 }];
			(geoChecksRepository.findGroupedByMonitorIdAndDateRange as jest.Mock).mockResolvedValue(geoData);

			const { service } = createService({ monitorsRepository, geoChecksRepository });
			const result = await service.getGeoChecksByMonitorId({
				teamId: TEAM_ID,
				monitorId: MONITOR_ID,
				dateRange: "recent",
				continents: ["NA"] as any,
			});

			expect(result.groupedGeoChecks).toEqual(geoData);
			expect(geoChecksRepository.findGroupedByMonitorIdAndDateRange).toHaveBeenCalled();
		});

		it("works with ping monitor type", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const geoChecksRepository = createGeoChecksRepositoryMock();
			const monitor = makeMonitor({ type: "ping", geoCheckEnabled: true });
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(monitor);
			(geoChecksRepository.findGroupedByMonitorIdAndDateRange as jest.Mock).mockResolvedValue([]);

			const { service } = createService({ monitorsRepository, geoChecksRepository });
			const result = await service.getGeoChecksByMonitorId({ teamId: TEAM_ID, monitorId: MONITOR_ID, dateRange: "day" });

			expect(result.groupedGeoChecks).toEqual([]);
		});

		const setupGeoRouting = () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const geoChecksRepository = createGeoChecksRepositoryMock();
			const checkRollupsRepository = createCheckRollupsRepositoryMock();
			const geoData = [{ bucketDate: "2026-03-10T00:00:00Z", continent: "NA", avgResponseTime: 50, totalChecks: 5, uptimePercentage: 100 }];
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor({ type: "http", geoCheckEnabled: true }));
			(geoChecksRepository.findGroupedByMonitorIdAndDateRange as jest.Mock).mockResolvedValue(geoData);
			(checkRollupsRepository.findGeoDateRange as jest.Mock).mockResolvedValue(geoData);
			const { service } = createService({ monitorsRepository, geoChecksRepository, checkRollupsRepository });
			return { service, geoChecksRepository, checkRollupsRepository, geoData };
		};

		it.each(["recent", "hour", "day"] as const)("reads raw geo checks for the %s range", async (dateRange) => {
			const { service, geoChecksRepository, checkRollupsRepository } = setupGeoRouting();

			await service.getGeoChecksByMonitorId({ teamId: TEAM_ID, monitorId: MONITOR_ID, dateRange, continents: ["NA"] });

			expect(geoChecksRepository.findGroupedByMonitorIdAndDateRange).toHaveBeenCalledWith(MONITOR_ID, dateRange, ["NA"]);
			expect(checkRollupsRepository.findGeoDateRange).not.toHaveBeenCalled();
		});

		it.each(["week", "month", "year", "all"] as const)("reads rollups for the %s range", async (dateRange) => {
			const { service, geoChecksRepository, checkRollupsRepository, geoData } = setupGeoRouting();

			const result = await service.getGeoChecksByMonitorId({ teamId: TEAM_ID, monitorId: MONITOR_ID, dateRange, continents: ["NA"] });

			expect(checkRollupsRepository.findGeoDateRange).toHaveBeenCalledWith(MONITOR_ID, dateRange, ["NA"]);
			expect(geoChecksRepository.findGroupedByMonitorIdAndDateRange).not.toHaveBeenCalled();
			expect(result.groupedGeoChecks).toEqual(geoData);
		});

		it("does not read rollups when geo checks are disabled", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checkRollupsRepository = createCheckRollupsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor({ type: "http", geoCheckEnabled: false }));
			const { service } = createService({ monitorsRepository, checkRollupsRepository });

			const result = await service.getGeoChecksByMonitorId({ teamId: TEAM_ID, monitorId: MONITOR_ID, dateRange: "year" });

			expect(result.groupedGeoChecks).toEqual([]);
			expect(checkRollupsRepository.findGeoDateRange).not.toHaveBeenCalled();
		});
	});

	describe("getMonitorById", () => {
		it("delegates to repository findById", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const monitor = makeMonitor();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(monitor);
			const { service } = createService({ monitorsRepository });

			const result = await service.getMonitorById({ teamId: TEAM_ID, monitorId: MONITOR_ID });
			expect(result).toEqual(monitor);
			expect(monitorsRepository.findById).toHaveBeenCalledWith(MONITOR_ID, TEAM_ID);
		});
	});

	describe("getMonitorsByTeamId", () => {
		it("returns monitors from repository", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const monitors = [makeMonitor({ id: "m1" }), makeMonitor({ id: "m2" })];
			(monitorsRepository.findByTeamId as jest.Mock).mockResolvedValue(monitors);
			const { service } = createService({ monitorsRepository });

			const result = await service.getMonitorsByTeamId({ teamId: TEAM_ID });
			expect(result).toHaveLength(2);
		});

		it("passes type and filter to repository", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findByTeamId as jest.Mock).mockResolvedValue([]);
			const { service } = createService({ monitorsRepository });

			await service.getMonitorsByTeamId({ teamId: TEAM_ID, type: "http", filter: "test" });
			expect(monitorsRepository.findByTeamId).toHaveBeenCalledWith(TEAM_ID, { type: "http", filter: "test" });
		});
	});

	describe("getDashboardByTeamId", () => {
		it("returns the repository dashboard for the team, passing limit and order through", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const dashboard = { summary: { totalMonitors: 1, upMonitors: 1 }, byType: [{ type: "http", count: 1 }], down: [], uptime: [] };
			(monitorsRepository.findDashboardByTeamId as jest.Mock).mockResolvedValue(dashboard);

			const { service } = createService({ monitorsRepository });
			const result = await service.getDashboardByTeamId({ teamId: TEAM_ID, limit: 3, order: "desc" });

			expect(monitorsRepository.findDashboardByTeamId).toHaveBeenCalledWith(TEAM_ID, { limit: 3, order: "desc" });
			expect(result).toBe(dashboard);
		});
	});

	describe("getStatusSummariesByTeamId", () => {
		it("returns the repository's status list for the team", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const statuses = [{ id: "m1", name: "API", type: "http", status: "up", uptimePercentage: 0.99 }];
			(monitorsRepository.findStatusSummariesByTeamId as jest.Mock).mockResolvedValue(statuses);

			const { service } = createService({ monitorsRepository });
			const result = await service.getStatusSummariesByTeamId({ teamId: TEAM_ID });

			expect(monitorsRepository.findStatusSummariesByTeamId).toHaveBeenCalledWith(TEAM_ID);
			expect(result).toBe(statuses);
		});
	});

	describe("getMonitorsByTeamId group filter", () => {
		it("passes the group to the repository", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findByTeamId as jest.Mock).mockResolvedValue([]);

			const { service } = createService({ monitorsRepository });
			await service.getMonitorsByTeamId({ teamId: TEAM_ID, group: "Websites" });

			expect(monitorsRepository.findByTeamId).toHaveBeenCalledWith(TEAM_ID, expect.objectContaining({ group: "Websites" }));
		});
	});

	describe("getMonitorGroupsByTeamId", () => {
		it("returns the repository's group summaries for the team and filters", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const summaries = [{ groupId: GROUP_ID, groupName: "Websites", totalMonitors: 2 }];
			monitorsRepository.findGroupSummariesByTeamId = jest.fn().mockResolvedValue(summaries) as never;

			const { service } = createService({ monitorsRepository });
			const result = await service.getMonitorGroupsByTeamId({ teamId: TEAM_ID, type: "http", tags: ["tag-1"], filter: "api", field: "name" });

			expect(monitorsRepository.findGroupSummariesByTeamId).toHaveBeenCalledWith(TEAM_ID, {
				type: "http",
				tags: ["tag-1"],
				filter: "api",
				field: "name",
			});
			expect(result).toBe(summaries);
		});
	});

	describe("getMonitorsWithChecksByTeamId", () => {
		it("returns summary, count, and monitors with normalized checks", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findMonitorsSummaryByTeamId as jest.Mock).mockResolvedValue({ totalMonitors: 1, upMonitors: 1 });
			(monitorsRepository.findMonitorCountByTeamIdAndType as jest.Mock).mockResolvedValue(1);
			(monitorsRepository.findByTeamIdWithStats as jest.Mock).mockResolvedValue([
				makeMonitor({
					recentChecks: [
						{ responseTime: 10, status: true, message: "OK" },
						{ responseTime: 20, status: true, message: "OK" },
					],
				}),
			]);

			const { service } = createService({ monitorsRepository });
			const result = await service.getMonitorsWithChecksByTeamId({ teamId: TEAM_ID });

			expect(result.summary).toMatchObject({ totalMonitors: 1 });
			expect(result.count).toBe(1);
			expect(result.monitors).toHaveLength(1);
		});

		it.each(["Websites", ""])("passes the group %j to the summary, the count and the list", async (group) => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findMonitorsSummaryByTeamId as jest.Mock).mockResolvedValue({ totalMonitors: 0 });
			(monitorsRepository.findMonitorCountByTeamIdAndType as jest.Mock).mockResolvedValue(0);
			(monitorsRepository.findByTeamIdWithStats as jest.Mock).mockResolvedValue([]);

			const { service } = createService({ monitorsRepository });
			await service.getMonitorsWithChecksByTeamId({ teamId: TEAM_ID, group });

			expect(monitorsRepository.findMonitorsSummaryByTeamId).toHaveBeenCalledWith(TEAM_ID, expect.objectContaining({ group }));
			expect(monitorsRepository.findMonitorCountByTeamIdAndType).toHaveBeenCalledWith(TEAM_ID, expect.objectContaining({ group }));
			expect(monitorsRepository.findByTeamIdWithStats).toHaveBeenCalledWith(TEAM_ID, expect.objectContaining({ group }));
		});

		it("passes the filter and its field to the count and the list", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findMonitorsSummaryByTeamId as jest.Mock).mockResolvedValue({ totalMonitors: 0 });
			(monitorsRepository.findMonitorCountByTeamIdAndType as jest.Mock).mockResolvedValue(0);
			(monitorsRepository.findByTeamIdWithStats as jest.Mock).mockResolvedValue([]);

			const { service } = createService({ monitorsRepository });
			await service.getMonitorsWithChecksByTeamId({ teamId: TEAM_ID, filter: "down", field: "status" });

			const search = expect.objectContaining({ filter: "down", field: "status" });
			expect(monitorsRepository.findMonitorCountByTeamIdAndType).toHaveBeenCalledWith(TEAM_ID, search);
			expect(monitorsRepository.findByTeamIdWithStats).toHaveBeenCalledWith(TEAM_ID, search);
		});

		it("returns null summary when repository returns null", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findMonitorsSummaryByTeamId as jest.Mock).mockResolvedValue(null);
			(monitorsRepository.findMonitorCountByTeamIdAndType as jest.Mock).mockResolvedValue(0);
			(monitorsRepository.findByTeamIdWithStats as jest.Mock).mockResolvedValue([]);

			const { service } = createService({ monitorsRepository });
			const result = await service.getMonitorsWithChecksByTeamId({ teamId: TEAM_ID });

			expect(result.summary).toBeNull();
			expect(result.monitors).toEqual([]);
		});

		it("uses snapshot (latest check only) for hardware type monitors", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findMonitorsSummaryByTeamId as jest.Mock).mockResolvedValue({ totalMonitors: 1 });
			(monitorsRepository.findMonitorCountByTeamIdAndType as jest.Mock).mockResolvedValue(1);
			(monitorsRepository.findByTeamIdWithStats as jest.Mock).mockResolvedValue([
				makeMonitor({
					type: "hardware",
					recentChecks: [
						{ responseTime: 10, status: true, message: "OK" },
						{ responseTime: 20, status: true, message: "OK" },
						{ responseTime: 30, status: true, message: "OK" },
					],
				}),
			]);

			const { service } = createService({ monitorsRepository });
			const result = await service.getMonitorsWithChecksByTeamId({ teamId: TEAM_ID, type: "hardware" });

			expect(result.monitors[0].recentChecks).toHaveLength(1);
			expect(result.monitors[0].recentChecks[0].responseTime).toBe(30);
		});

		it("uses snapshot for hardware type when type is array with hardware", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findMonitorsSummaryByTeamId as jest.Mock).mockResolvedValue({ totalMonitors: 1 });
			(monitorsRepository.findMonitorCountByTeamIdAndType as jest.Mock).mockResolvedValue(1);
			(monitorsRepository.findByTeamIdWithStats as jest.Mock).mockResolvedValue([
				makeMonitor({
					type: "hardware",
					recentChecks: [
						{ responseTime: 10, status: true, message: "OK" },
						{ responseTime: 20, status: true, message: "OK" },
					],
				}),
			]);

			const { service } = createService({ monitorsRepository });
			const result = await service.getMonitorsWithChecksByTeamId({ teamId: TEAM_ID, type: ["hardware"] });

			expect(result.monitors[0].recentChecks).toHaveLength(1);
			expect(result.monitors[0].recentChecks[0].responseTime).toBe(20);
		});

		it("normalizes checks for non-snapshot types when type is an array", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findMonitorsSummaryByTeamId as jest.Mock).mockResolvedValue({ totalMonitors: 1 });
			(monitorsRepository.findMonitorCountByTeamIdAndType as jest.Mock).mockResolvedValue(1);
			(monitorsRepository.findByTeamIdWithStats as jest.Mock).mockResolvedValue([
				makeMonitor({
					type: "http",
					recentChecks: [
						{ responseTime: 10, status: true, message: "OK" },
						{ responseTime: 20, status: true, message: "OK" },
					],
				}),
			]);

			const { service } = createService({ monitorsRepository });
			const result = await service.getMonitorsWithChecksByTeamId({ teamId: TEAM_ID, type: ["http", "ping"] });

			expect(result.monitors[0].recentChecks.length).toBeGreaterThan(0);
		});

		it("normalizes checks when type is undefined (mixed types)", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findMonitorsSummaryByTeamId as jest.Mock).mockResolvedValue({ totalMonitors: 2 });
			(monitorsRepository.findMonitorCountByTeamIdAndType as jest.Mock).mockResolvedValue(2);
			(monitorsRepository.findByTeamIdWithStats as jest.Mock).mockResolvedValue([
				makeMonitor({
					id: "m1",
					type: "http",
					recentChecks: [
						{ responseTime: 10, status: true, message: "OK" },
						{ responseTime: 20, status: true, message: "OK" },
					],
				}),
				makeMonitor({
					id: "m2",
					type: "hardware",
					recentChecks: [
						{ responseTime: 10, status: true, message: "OK" },
						{ responseTime: 20, status: true, message: "OK" },
						{ responseTime: 30, status: true, message: "OK" },
					],
				}),
			]);

			const { service } = createService({ monitorsRepository });
			const result = await service.getMonitorsWithChecksByTeamId({ teamId: TEAM_ID });

			// http monitor gets normalized, hardware gets snapshot (1 check)
			expect(result.monitors[1].recentChecks).toHaveLength(1);
			expect(result.monitors[0].recentChecks.length).toBeGreaterThan(0);
		});

		it("handles monitors with empty recentChecks", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findMonitorsSummaryByTeamId as jest.Mock).mockResolvedValue({ totalMonitors: 1 });
			(monitorsRepository.findMonitorCountByTeamIdAndType as jest.Mock).mockResolvedValue(1);
			(monitorsRepository.findByTeamIdWithStats as jest.Mock).mockResolvedValue([makeMonitor({ recentChecks: [] })]);

			const { service } = createService({ monitorsRepository });
			const result = await service.getMonitorsWithChecksByTeamId({ teamId: TEAM_ID });

			expect(result.monitors[0].recentChecks).toEqual([]);
		});

		it("handles monitors with undefined recentChecks", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findMonitorsSummaryByTeamId as jest.Mock).mockResolvedValue({ totalMonitors: 1 });
			(monitorsRepository.findMonitorCountByTeamIdAndType as jest.Mock).mockResolvedValue(1);
			(monitorsRepository.findByTeamIdWithStats as jest.Mock).mockResolvedValue([makeMonitor({ recentChecks: undefined })]);

			const { service } = createService({ monitorsRepository });
			const result = await service.getMonitorsWithChecksByTeamId({ teamId: TEAM_ID });

			expect(result.monitors[0].recentChecks).toEqual([]);
		});

		it("passes all query params to repository", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findMonitorsSummaryByTeamId as jest.Mock).mockResolvedValue({ totalMonitors: 0 });
			(monitorsRepository.findMonitorCountByTeamIdAndType as jest.Mock).mockResolvedValue(0);
			(monitorsRepository.findByTeamIdWithStats as jest.Mock).mockResolvedValue([]);

			const { service } = createService({ monitorsRepository });
			await service.getMonitorsWithChecksByTeamId({
				teamId: TEAM_ID,
				limit: 10,
				type: "http",
				page: 1,
				rowsPerPage: 25,
				filter: "test",
				field: "name",
				order: "asc",
			});

			expect(monitorsRepository.findByTeamIdWithStats).toHaveBeenCalledWith(TEAM_ID, {
				limit: 10,
				type: "http",
				page: 1,
				rowsPerPage: 25,
				filter: "test",
				field: "name",
				order: "asc",
			});
		});
	});

	describe("getAllGames", () => {
		it("returns the games map", () => {
			const games = { cs2: { name: "Counter-Strike 2" } };
			const { service } = createService({ games });
			expect(service.getAllGames()).toEqual(games);
		});
	});

	describe("editMonitor", () => {
		it("updates monitor and refreshes job", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const updatedMonitor = makeMonitor({ name: "Updated" });
			(monitorsRepository.updateById as jest.Mock).mockResolvedValue(updatedMonitor);
			const { service, jobQueue } = createService({ monitorsRepository });

			const result = await service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: { name: "Updated" } });

			expect(result).toMatchObject({ name: "Updated" });
			expect(monitorsRepository.updateById).toHaveBeenCalledWith(
				MONITOR_ID,
				TEAM_ID,
				{ name: "Updated" },
				{ unsetProxyId: false, unsetDockerTls: false, unsetSecret: false }
			);
			expect(jobQueue.updateJob).toHaveBeenCalledWith(updatedMonitor);
		});

		it("flags the monitor when the edit sends a secret", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.updateById as jest.Mock).mockResolvedValue(makeMonitor());
			const { service } = createService({ monitorsRepository });

			await service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: { secret: "new-secret" } });

			const [, , patch] = (monitorsRepository.updateById as jest.Mock).mock.calls[0] as [string, string, Record<string, unknown>];
			expect(patch.secret).toBe("new-secret");
			expect(patch.secretSet).toBe(true);
		});

		it.each([
			["an empty secret", ""],
			["a secret of only spaces", "   "],
		])("keeps the stored secret when the edit sends %s", async (_label, secret) => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.updateById as jest.Mock).mockResolvedValue(makeMonitor());
			const { service } = createService({ monitorsRepository });

			await service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: { name: "x", secret } });

			expect(monitorsRepository.updateById).toHaveBeenCalledWith(
				MONITOR_ID,
				TEAM_ID,
				{ name: "x" },
				{ unsetProxyId: false, unsetDockerTls: false, unsetSecret: false }
			);
		});

		it("removes the stored secret when the edit sends clearSecret", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.updateById as jest.Mock).mockResolvedValue(makeMonitor());
			const { service } = createService({ monitorsRepository });

			await service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: { clearSecret: true } });

			expect(monitorsRepository.updateById).toHaveBeenCalledWith(
				MONITOR_ID,
				TEAM_ID,
				{ secretSet: false },
				{ unsetProxyId: false, unsetDockerTls: false, unsetSecret: true }
			);
		});

		it("removes the stored secret when clearSecret comes with an empty secret", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.updateById as jest.Mock).mockResolvedValue(makeMonitor());
			const { service } = createService({ monitorsRepository });

			await service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: { secret: "", clearSecret: true } });

			expect(monitorsRepository.updateById).toHaveBeenCalledWith(
				MONITOR_ID,
				TEAM_ID,
				{ secretSet: false },
				{ unsetProxyId: false, unsetDockerTls: false, unsetSecret: true }
			);
		});

		it("keeps clearSecret out of the patch when it is false", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.updateById as jest.Mock).mockResolvedValue(makeMonitor());
			const { service } = createService({ monitorsRepository });

			await service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: { name: "x", clearSecret: false } });

			expect(monitorsRepository.updateById).toHaveBeenCalledWith(
				MONITOR_ID,
				TEAM_ID,
				{ name: "x" },
				{ unsetProxyId: false, unsetDockerTls: false, unsetSecret: false }
			);
		});

		it("writes a new secret sent with clearSecret false", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.updateById as jest.Mock).mockResolvedValue(makeMonitor());
			const { service } = createService({ monitorsRepository });

			await service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: { secret: "new-secret", clearSecret: false } });

			expect(monitorsRepository.updateById).toHaveBeenCalledWith(
				MONITOR_ID,
				TEAM_ID,
				{ secret: "new-secret", secretSet: true },
				{ unsetProxyId: false, unsetDockerTls: false, unsetSecret: false }
			);
		});

		it("records the header names when the edit sends headers", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor());
			(monitorsRepository.updateById as jest.Mock).mockResolvedValue(makeMonitor());
			const { service } = createService({ monitorsRepository });
			const headers = [{ key: "X-Api-Key", value: "abc" }];

			await service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: { headers } });

			const [, , patch] = (monitorsRepository.updateById as jest.Mock).mock.calls[0] as [string, string, Record<string, unknown>];
			expect(patch.headers).toEqual(headers);
			expect(patch.headerKeys).toEqual(["X-Api-Key"]);
			expect(monitorsRepository.findHeadersById).not.toHaveBeenCalled();
		});

		it("keeps the stored value of a header the edit sends blank, matching names case-insensitively", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor());
			(monitorsRepository.findHeadersById as jest.Mock).mockResolvedValue([
				{ key: "X-Api-Key", value: "stored" },
				{ key: "NC-Token", value: "dropped" },
			]);
			(monitorsRepository.updateById as jest.Mock).mockResolvedValue(makeMonitor());
			const { service } = createService({ monitorsRepository });

			await service.editMonitor({
				teamId: TEAM_ID,
				monitorId: MONITOR_ID,
				body: {
					headers: [
						{ key: "x-api-key", value: "" },
						{ key: "X-New", value: "fresh" },
					],
				},
			});

			expect(monitorsRepository.findById).toHaveBeenCalledWith(MONITOR_ID, TEAM_ID);
			const [, , patch] = (monitorsRepository.updateById as jest.Mock).mock.calls[0] as [string, string, Record<string, unknown>];
			expect(patch.headers).toEqual([
				{ key: "x-api-key", value: "stored" },
				{ key: "X-New", value: "fresh" },
			]);
			expect(patch.headerKeys).toEqual(["x-api-key", "X-New"]);
		});

		it("rejects with a 422 when a blank value names a header that was not stored", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor());
			const { service } = createService({ monitorsRepository });

			await expect(
				service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: { headers: [{ key: "X-Api-Key", value: "" }] } })
			).rejects.toMatchObject({ definition: monitorErrors.headerValueRequired });
			expect(monitorsRepository.updateById).not.toHaveBeenCalled();
		});

		it("rejects headers on a stored monitor that is not an http monitor, even when the edit sends no type", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor({ type: "ping" }));
			const { service } = createService({ monitorsRepository });

			await expect(
				service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: { headers: [{ key: "X-Api-Key", value: "abc" }] } })
			).rejects.toMatchObject({ definition: monitorErrors.headersNotSupported });
			expect(monitorsRepository.findById).toHaveBeenCalledWith(MONITOR_ID, TEAM_ID);
			expect(monitorsRepository.updateById).not.toHaveBeenCalled();
		});

		it("rejects headers on a stored monitor that is not an http monitor when the edit claims the http type", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor({ type: "hardware" }));
			const { service } = createService({ monitorsRepository });

			await expect(
				service.editMonitor({
					teamId: TEAM_ID,
					monitorId: MONITOR_ID,
					body: { type: "http", headers: [{ key: "X-Api-Key", value: "abc" }] },
				})
			).rejects.toMatchObject({ definition: monitorErrors.headersNotSupported });
			expect(monitorsRepository.updateById).not.toHaveBeenCalled();
		});

		it("lets an edit clear the headers of a monitor that is not an http monitor without loading it", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.updateById as jest.Mock).mockResolvedValue(makeMonitor({ type: "ping" }));
			const { service } = createService({ monitorsRepository });

			await service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: { headers: [] } });

			const [, , patch] = (monitorsRepository.updateById as jest.Mock).mock.calls[0] as [string, string, Record<string, unknown>];
			expect(patch.headers).toEqual([]);
			expect(patch.headerKeys).toEqual([]);
			expect(monitorsRepository.findById).not.toHaveBeenCalled();
		});

		it("leaves the stored secret and its flag alone when the edit omits the secret", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.updateById as jest.Mock).mockResolvedValue(makeMonitor());
			const { service } = createService({ monitorsRepository });

			await service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: { name: "Renamed" } });

			const [, , patch] = (monitorsRepository.updateById as jest.Mock).mock.calls[0] as [string, string, Record<string, unknown>];
			expect(patch).not.toHaveProperty("secret");
			expect(patch).not.toHaveProperty("secretSet");
		});

		it("keeps proxyId and does not unset it when proxyMode is custom", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.updateById as jest.Mock).mockResolvedValue(makeMonitor());
			const { service } = createService({ monitorsRepository });

			await service.editMonitor({
				teamId: TEAM_ID,
				monitorId: MONITOR_ID,
				body: { proxyMode: "custom", proxyId: "64b7a1f2c9e77a001a2b3c4d" } as any,
			});

			expect(monitorsRepository.updateById).toHaveBeenCalledWith(
				MONITOR_ID,
				TEAM_ID,
				{ proxyMode: "custom", proxyId: "64b7a1f2c9e77a001a2b3c4d" },
				{ unsetProxyId: false, unsetDockerTls: false, unsetSecret: false }
			);
		});

		it("strips proxyId and unsets it when proxyMode moves off custom", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.updateById as jest.Mock).mockResolvedValue(makeMonitor());
			const { service } = createService({ monitorsRepository });

			await service.editMonitor({
				teamId: TEAM_ID,
				monitorId: MONITOR_ID,
				body: { proxyMode: "inherit", proxyId: "64b7a1f2c9e77a001a2b3c4d" } as any,
			});

			expect(monitorsRepository.updateById).toHaveBeenCalledWith(
				MONITOR_ID,
				TEAM_ID,
				{ proxyMode: "inherit" },
				{ unsetProxyId: true, unsetDockerTls: false, unsetSecret: false }
			);
		});
	});

	describe("updateNotifications", () => {
		it("updates notifications and refreshes jobs when modifiedCount > 0", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const monitors = [makeMonitor({ id: "m1" }), makeMonitor({ id: "m2" })];
			(monitorsRepository.updateNotifications as jest.Mock).mockResolvedValue(2);
			(monitorsRepository.findByIds as jest.Mock).mockResolvedValue(monitors);
			const { service, jobQueue } = createService({ monitorsRepository });

			const result = await service.updateNotifications({
				teamId: TEAM_ID,
				monitorIds: ["m1", "m2"],
				notificationIds: ["n1"],
				action: "add",
			});

			expect(result).toBe(2);
			expect(monitorsRepository.findByIds).toHaveBeenCalledWith(["m1", "m2"]);
			expect(jobQueue.updateJob).toHaveBeenCalledTimes(2);
		});

		it("skips job refresh when modifiedCount is 0", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.updateNotifications as jest.Mock).mockResolvedValue(0);
			const { service, jobQueue } = createService({ monitorsRepository });

			const result = await service.updateNotifications({
				teamId: TEAM_ID,
				monitorIds: ["m1"],
				notificationIds: ["n1"],
				action: "remove",
			});

			expect(result).toBe(0);
			expect(monitorsRepository.findByIds).not.toHaveBeenCalled();
			expect(jobQueue.updateJob).not.toHaveBeenCalled();
		});
	});

	describe("pauseMonitor", () => {
		it("resumes job when monitor is active after toggle", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const monitor = makeMonitor({ isActive: true });
			(monitorsRepository.togglePauseById as jest.Mock).mockResolvedValue(monitor);
			const { service, jobQueue } = createService({ monitorsRepository });

			const result = await service.pauseMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID });

			expect(result.isActive).toBe(true);
			expect(jobQueue.resumeJob).toHaveBeenCalledWith(monitor);
			expect(jobQueue.pauseJob).not.toHaveBeenCalled();
		});

		it("pauses job when monitor is inactive after toggle", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const monitor = makeMonitor({ isActive: false });
			(monitorsRepository.togglePauseById as jest.Mock).mockResolvedValue(monitor);
			const { service, jobQueue } = createService({ monitorsRepository });

			const result = await service.pauseMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID });

			expect(result.isActive).toBe(false);
			expect(jobQueue.pauseJob).toHaveBeenCalledWith(monitor);
			expect(jobQueue.resumeJob).not.toHaveBeenCalled();
		});
	});

	describe("bulkPauseMonitors", () => {
		it("resumes jobs for monitors that are active after bulk toggle", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const monitors = [makeMonitor({ id: "m1", isActive: true }), makeMonitor({ id: "m2", isActive: true })];
			(monitorsRepository.bulkTogglePause as jest.Mock).mockResolvedValue(monitors);
			const { service, jobQueue } = createService({ monitorsRepository });

			const result = await service.bulkPauseMonitors({
				teamId: TEAM_ID,
				monitorIds: ["m1", "m2"],
				pause: false,
			});

			expect(result.monitors).toHaveLength(2);
			expect(result.failedCount).toBe(0);
			expect(monitorsRepository.bulkTogglePause).toHaveBeenCalledWith(["m1", "m2"], TEAM_ID, false);
			expect(jobQueue.resumeJob).toHaveBeenCalledTimes(2);
			expect(jobQueue.pauseJob).not.toHaveBeenCalled();
		});

		it("pauses jobs for monitors that are inactive after bulk toggle", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const monitors = [makeMonitor({ id: "m1", isActive: false }), makeMonitor({ id: "m2", isActive: false })];
			(monitorsRepository.bulkTogglePause as jest.Mock).mockResolvedValue(monitors);
			const { service, jobQueue } = createService({ monitorsRepository });

			const result = await service.bulkPauseMonitors({
				teamId: TEAM_ID,
				monitorIds: ["m1", "m2"],
				pause: true,
			});

			expect(result.monitors).toHaveLength(2);
			expect(result.failedCount).toBe(0);
			expect(monitorsRepository.bulkTogglePause).toHaveBeenCalledWith(["m1", "m2"], TEAM_ID, true);
			expect(jobQueue.pauseJob).toHaveBeenCalledTimes(2);
			expect(jobQueue.resumeJob).not.toHaveBeenCalled();
		});

		it("handles mixed active/inactive monitors correctly", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const activeMonitor = makeMonitor({ id: "m1", isActive: true });
			const pausedMonitor = makeMonitor({ id: "m2", isActive: false });
			(monitorsRepository.bulkTogglePause as jest.Mock).mockResolvedValue([activeMonitor, pausedMonitor]);
			const { service, jobQueue } = createService({ monitorsRepository });

			const result = await service.bulkPauseMonitors({
				teamId: TEAM_ID,
				monitorIds: ["m1", "m2"],
				pause: true,
			});

			expect(result.monitors).toHaveLength(2);
			expect(result.failedCount).toBe(0);
			expect(jobQueue.resumeJob).toHaveBeenCalledTimes(1);
			expect(jobQueue.resumeJob).toHaveBeenCalledWith(activeMonitor);
			expect(jobQueue.pauseJob).toHaveBeenCalledTimes(1);
			expect(jobQueue.pauseJob).toHaveBeenCalledWith(pausedMonitor);
		});

		it("returns empty array when no monitors were affected", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.bulkTogglePause as jest.Mock).mockResolvedValue([]);
			const { service, jobQueue } = createService({ monitorsRepository });

			const result = await service.bulkPauseMonitors({
				teamId: TEAM_ID,
				monitorIds: ["m1", "m2"],
				pause: true,
			});

			expect(result.monitors).toHaveLength(0);
			expect(result.failedCount).toBe(0);
			expect(jobQueue.pauseJob).not.toHaveBeenCalled();
			expect(jobQueue.resumeJob).not.toHaveBeenCalled();
		});

		it("works with a single monitor", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const monitor = makeMonitor({ id: "m1", isActive: false });
			(monitorsRepository.bulkTogglePause as jest.Mock).mockResolvedValue([monitor]);
			const { service, jobQueue } = createService({ monitorsRepository });

			const result = await service.bulkPauseMonitors({
				teamId: TEAM_ID,
				monitorIds: ["m1"],
				pause: true,
			});

			expect(result.monitors).toHaveLength(1);
			expect(result.failedCount).toBe(0);
			expect(jobQueue.pauseJob).toHaveBeenCalledWith(monitor);
		});

		it("returns failedCount and logs errors when multiple job operations reject", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const monitors = [
				makeMonitor({ id: "m1", isActive: false }),
				makeMonitor({ id: "m2", isActive: false }),
				makeMonitor({ id: "m3", isActive: false }),
			];
			(monitorsRepository.bulkTogglePause as jest.Mock).mockResolvedValue(monitors);
			const jobQueue = createJobQueueMock();
			(jobQueue.pauseJob as jest.Mock)
				.mockRejectedValueOnce(new Error("Queue failure 1"))
				.mockResolvedValueOnce(undefined)
				.mockRejectedValueOnce(new Error("Queue failure 2"));

			const logger = createMockLogger();
			const { service } = createService({ monitorsRepository, jobQueue, logger });

			const result = await service.bulkPauseMonitors({
				teamId: TEAM_ID,
				monitorIds: ["m1", "m2", "m3"],
				pause: true,
			});

			expect(result.monitors).toHaveLength(3);
			expect(result.failedCount).toBe(2);
			expect(logger.error).toHaveBeenCalledTimes(2);
			expect(logger.error).toHaveBeenCalledWith(
				{ err: new Error("Queue failure 1"), monitorId: "m1", action: "pause" },
				"Failed to sync job queue for monitor during bulk pause/resume"
			);
			expect(logger.error).toHaveBeenCalledWith(
				{ err: new Error("Queue failure 2"), monitorId: "m3", action: "pause" },
				"Failed to sync job queue for monitor during bulk pause/resume"
			);
		});

		it("logs a resume failure when the rejection is not an Error instance", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const monitors = [makeMonitor({ id: "m1", isActive: true })];
			(monitorsRepository.bulkTogglePause as jest.Mock).mockResolvedValue(monitors);
			const jobQueue = createJobQueueMock();
			// Reject with a non-Error value to exercise the `instanceof Error` false branch
			(jobQueue.resumeJob as jest.Mock).mockRejectedValueOnce("queue blew up");

			const logger = createMockLogger();
			const { service } = createService({ monitorsRepository, jobQueue, logger });

			const result = await service.bulkPauseMonitors({
				teamId: TEAM_ID,
				monitorIds: ["m1"],
				pause: false,
			});

			expect(result.failedCount).toBe(1);
			expect(logger.error).toHaveBeenCalledTimes(1);
			expect(logger.error).toHaveBeenCalledWith(
				{ err: "queue blew up", monitorId: "m1", action: "resume" },
				"Failed to sync job queue for monitor during bulk pause/resume"
			);
			expect(logger.child).toHaveBeenCalledWith({ service: "MonitorService" });
		});

		it("logs 'unknown' when the failing monitor has no id", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const monitors = [makeMonitor({ id: "", isActive: false })];
			(monitorsRepository.bulkTogglePause as jest.Mock).mockResolvedValue(monitors);
			const jobQueue = createJobQueueMock();
			(jobQueue.pauseJob as jest.Mock).mockRejectedValueOnce(new Error("boom"));

			const logger = createMockLogger();
			const { service } = createService({ monitorsRepository, jobQueue, logger });

			const result = await service.bulkPauseMonitors({
				teamId: TEAM_ID,
				monitorIds: ["m1"],
				pause: true,
			});

			expect(result.failedCount).toBe(1);
			expect(logger.error).toHaveBeenCalledWith(
				expect.objectContaining({ monitorId: "unknown", action: "pause" }),
				"Failed to sync job queue for monitor during bulk pause/resume"
			);
		});

		it("logs 'unknown' when the failing monitor at the rejected index is nullish", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			// Defensive: bulkTogglePause returns an array containing a nullish entry; the
			// inner map throws TypeError, the forEach hits the `?.` short-circuit branch.
			(monitorsRepository.bulkTogglePause as jest.Mock).mockResolvedValue([undefined]);
			const logger = createMockLogger();
			const { service } = createService({ monitorsRepository, logger });

			const result = await service.bulkPauseMonitors({
				teamId: TEAM_ID,
				monitorIds: ["m1"],
				pause: true,
			});

			expect(result.failedCount).toBe(1);
			expect(logger.error).toHaveBeenCalledWith(
				expect.objectContaining({ monitorId: "unknown", action: "pause" }),
				"Failed to sync job queue for monitor during bulk pause/resume"
			);
		});
	});

	describe("deleteMonitor", () => {
		it("deletes the monitor's check rollups", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const checkRollupsRepository = createCheckRollupsRepositoryMock();
			const monitorStatsRepository = createMonitorStatsRepositoryMock();
			const statusPagesRepository = createStatusPagesRepositoryMock();
			const incidentsRepository = createIncidentsRepositoryMock();
			const geoChecksRepository = createGeoChecksRepositoryMock();
			(monitorsRepository.deleteById as jest.Mock).mockResolvedValue(makeMonitor());
			(monitorStatsRepository.deleteByMonitorId as jest.Mock).mockResolvedValue({});
			(checksRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			(statusPagesRepository.removeMonitorFromStatusPages as jest.Mock).mockResolvedValue(0);
			(incidentsRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			(geoChecksRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			const { service } = createService({
				monitorsRepository,
				checksRepository,
				checkRollupsRepository,
				monitorStatsRepository,
				statusPagesRepository,
				incidentsRepository,
				geoChecksRepository,
			});

			await service.deleteMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID });

			expect(checkRollupsRepository.deleteByMonitorId).toHaveBeenCalledWith(MONITOR_ID);
		});

		it("logs warning when check rollups deletion fails", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const checkRollupsRepository = createCheckRollupsRepositoryMock();
			const monitorStatsRepository = createMonitorStatsRepositoryMock();
			const statusPagesRepository = createStatusPagesRepositoryMock();
			const incidentsRepository = createIncidentsRepositoryMock();
			const geoChecksRepository = createGeoChecksRepositoryMock();
			(monitorsRepository.deleteById as jest.Mock).mockResolvedValue(makeMonitor());
			(monitorStatsRepository.deleteByMonitorId as jest.Mock).mockResolvedValue({});
			(checksRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			(checkRollupsRepository.deleteByMonitorId as jest.Mock).mockRejectedValue(new Error("rollups error"));
			(statusPagesRepository.removeMonitorFromStatusPages as jest.Mock).mockResolvedValue(0);
			(incidentsRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			(geoChecksRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			const logger = createMockLogger();
			const { service } = createService({
				monitorsRepository,
				checksRepository,
				checkRollupsRepository,
				monitorStatsRepository,
				statusPagesRepository,
				incidentsRepository,
				geoChecksRepository,
				logger,
			});

			await service.deleteMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID });

			expect(logger.warn).toHaveBeenCalledWith(
				expect.objectContaining({ err: new Error("rollups error"), monitorId: "monitor-1" }),
				"Error deleting check rollups for monitor"
			);
		});

		it("deletes monitor and all associated data", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const monitorStatsRepository = createMonitorStatsRepositoryMock();
			const statusPagesRepository = createStatusPagesRepositoryMock();
			const incidentsRepository = createIncidentsRepositoryMock();
			const geoChecksRepository = createGeoChecksRepositoryMock();
			const maintenanceWindowsRepository = createMaintenanceWindowsRepositoryMock();

			const monitor = makeMonitor();
			(monitorsRepository.deleteById as jest.Mock).mockResolvedValue(monitor);
			(monitorStatsRepository.deleteByMonitorId as jest.Mock).mockResolvedValue({});
			(checksRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(5);
			(statusPagesRepository.removeMonitorFromStatusPages as jest.Mock).mockResolvedValue(1);
			(incidentsRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(2);
			(geoChecksRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(3);
			(maintenanceWindowsRepository.removeMonitorFromMaintenanceWindows as jest.Mock).mockResolvedValue(1);

			const { service, jobQueue } = createService({
				monitorsRepository,
				checksRepository,
				monitorStatsRepository,
				statusPagesRepository,
				incidentsRepository,
				geoChecksRepository,
				maintenanceWindowsRepository,
			});

			const result = await service.deleteMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID });

			expect(result).toEqual(monitor);
			expect(monitorStatsRepository.deleteByMonitorId).toHaveBeenCalledWith(MONITOR_ID);
			expect(checksRepository.deleteByMonitorId).toHaveBeenCalledWith(MONITOR_ID);
			expect(statusPagesRepository.removeMonitorFromStatusPages).toHaveBeenCalledWith(MONITOR_ID);
			expect(incidentsRepository.deleteByMonitorId).toHaveBeenCalledWith(MONITOR_ID, TEAM_ID);
			expect(geoChecksRepository.deleteByMonitorId).toHaveBeenCalledWith(MONITOR_ID);
			expect(maintenanceWindowsRepository.removeMonitorFromMaintenanceWindows).toHaveBeenCalledWith(MONITOR_ID, TEAM_ID);
			expect(jobQueue.deleteJob).toHaveBeenCalledWith(monitor);
		});

		it("logs a warning and still deletes the job when removing the monitor from maintenance windows fails", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const monitorStatsRepository = createMonitorStatsRepositoryMock();
			const statusPagesRepository = createStatusPagesRepositoryMock();
			const incidentsRepository = createIncidentsRepositoryMock();
			const geoChecksRepository = createGeoChecksRepositoryMock();
			const maintenanceWindowsRepository = createMaintenanceWindowsRepositoryMock();

			const monitor = makeMonitor();
			(monitorsRepository.deleteById as jest.Mock).mockResolvedValue(monitor);
			(monitorStatsRepository.deleteByMonitorId as jest.Mock).mockResolvedValue({});
			(checksRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			(statusPagesRepository.removeMonitorFromStatusPages as jest.Mock).mockResolvedValue(0);
			(incidentsRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			(geoChecksRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			(maintenanceWindowsRepository.removeMonitorFromMaintenanceWindows as jest.Mock).mockRejectedValue(new Error("maintenance error"));

			const logger = createMockLogger();
			const { service, jobQueue } = createService({
				monitorsRepository,
				checksRepository,
				monitorStatsRepository,
				statusPagesRepository,
				incidentsRepository,
				geoChecksRepository,
				maintenanceWindowsRepository,
				logger,
			});

			await service.deleteMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID });

			expect(logger.warn).toHaveBeenCalledWith(
				expect.objectContaining({ err: new Error("maintenance error"), monitorId: "monitor-1" }),
				"Error removing monitor from maintenance windows"
			);
			expect(jobQueue.deleteJob).toHaveBeenCalledWith(monitor);
		});

		it("logs warning when monitorStats deletion fails with Error", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const monitorStatsRepository = createMonitorStatsRepositoryMock();
			const statusPagesRepository = createStatusPagesRepositoryMock();
			const incidentsRepository = createIncidentsRepositoryMock();
			const geoChecksRepository = createGeoChecksRepositoryMock();

			const monitor = makeMonitor();
			(monitorsRepository.deleteById as jest.Mock).mockResolvedValue(monitor);
			(monitorStatsRepository.deleteByMonitorId as jest.Mock).mockRejectedValue(new Error("stats error"));
			(checksRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			(statusPagesRepository.removeMonitorFromStatusPages as jest.Mock).mockResolvedValue(0);
			(incidentsRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			(geoChecksRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);

			const logger = createMockLogger();
			const { service } = createService({
				monitorsRepository,
				checksRepository,
				monitorStatsRepository,
				statusPagesRepository,
				incidentsRepository,
				geoChecksRepository,
				logger,
			});

			await service.deleteMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID });

			expect(logger.warn).toHaveBeenCalledWith(
				expect.objectContaining({ err: new Error("stats error"), monitorId: "monitor-1" }),
				"Error deleting monitor stats for monitor"
			);
		});

		it("logs warning when monitorStats deletion fails with non-Error", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const monitorStatsRepository = createMonitorStatsRepositoryMock();
			const statusPagesRepository = createStatusPagesRepositoryMock();
			const incidentsRepository = createIncidentsRepositoryMock();
			const geoChecksRepository = createGeoChecksRepositoryMock();

			const monitor = makeMonitor();
			(monitorsRepository.deleteById as jest.Mock).mockResolvedValue(monitor);
			(monitorStatsRepository.deleteByMonitorId as jest.Mock).mockRejectedValue("string error");
			(checksRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			(statusPagesRepository.removeMonitorFromStatusPages as jest.Mock).mockResolvedValue(0);
			(incidentsRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			(geoChecksRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);

			const logger = createMockLogger();
			const { service } = createService({
				monitorsRepository,
				checksRepository,
				monitorStatsRepository,
				statusPagesRepository,
				incidentsRepository,
				geoChecksRepository,
				logger,
			});

			await service.deleteMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID });

			expect(logger.warn).toHaveBeenCalledWith(
				expect.objectContaining({ err: "string error", monitorId: "monitor-1" }),
				"Error deleting monitor stats for monitor"
			);
		});

		it("logs warning when checks deletion fails with Error", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const monitorStatsRepository = createMonitorStatsRepositoryMock();
			const statusPagesRepository = createStatusPagesRepositoryMock();
			const incidentsRepository = createIncidentsRepositoryMock();
			const geoChecksRepository = createGeoChecksRepositoryMock();

			const monitor = makeMonitor();
			(monitorsRepository.deleteById as jest.Mock).mockResolvedValue(monitor);
			(monitorStatsRepository.deleteByMonitorId as jest.Mock).mockResolvedValue({});
			(checksRepository.deleteByMonitorId as jest.Mock).mockRejectedValue(new Error("checks error"));
			(statusPagesRepository.removeMonitorFromStatusPages as jest.Mock).mockResolvedValue(0);
			(incidentsRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			(geoChecksRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);

			const logger = createMockLogger();
			const { service } = createService({
				monitorsRepository,
				checksRepository,
				monitorStatsRepository,
				statusPagesRepository,
				incidentsRepository,
				geoChecksRepository,
				logger,
			});

			await service.deleteMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID });

			expect(logger.warn).toHaveBeenCalledWith(
				expect.objectContaining({ err: new Error("checks error"), monitorId: "monitor-1" }),
				"Error deleting checks for monitor"
			);
		});

		it("logs warning when checks deletion fails with non-Error", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const monitorStatsRepository = createMonitorStatsRepositoryMock();
			const statusPagesRepository = createStatusPagesRepositoryMock();
			const incidentsRepository = createIncidentsRepositoryMock();
			const geoChecksRepository = createGeoChecksRepositoryMock();

			const monitor = makeMonitor();
			(monitorsRepository.deleteById as jest.Mock).mockResolvedValue(monitor);
			(monitorStatsRepository.deleteByMonitorId as jest.Mock).mockResolvedValue({});
			(checksRepository.deleteByMonitorId as jest.Mock).mockRejectedValue(42);
			(statusPagesRepository.removeMonitorFromStatusPages as jest.Mock).mockResolvedValue(0);
			(incidentsRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			(geoChecksRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);

			const logger = createMockLogger();
			const { service } = createService({
				monitorsRepository,
				checksRepository,
				monitorStatsRepository,
				statusPagesRepository,
				incidentsRepository,
				geoChecksRepository,
				logger,
			});

			await service.deleteMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID });

			expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ err: 42, monitorId: "monitor-1" }), "Error deleting checks for monitor");
		});

		it("logs warning when status pages removal fails with Error", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const monitorStatsRepository = createMonitorStatsRepositoryMock();
			const statusPagesRepository = createStatusPagesRepositoryMock();
			const incidentsRepository = createIncidentsRepositoryMock();
			const geoChecksRepository = createGeoChecksRepositoryMock();

			const monitor = makeMonitor();
			(monitorsRepository.deleteById as jest.Mock).mockResolvedValue(monitor);
			(monitorStatsRepository.deleteByMonitorId as jest.Mock).mockResolvedValue({});
			(checksRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			(statusPagesRepository.removeMonitorFromStatusPages as jest.Mock).mockRejectedValue(new Error("status pages error"));
			(incidentsRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			(geoChecksRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);

			const logger = createMockLogger();
			const { service } = createService({
				monitorsRepository,
				checksRepository,
				monitorStatsRepository,
				statusPagesRepository,
				incidentsRepository,
				geoChecksRepository,
				logger,
			});

			await service.deleteMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID });

			expect(logger.warn).toHaveBeenCalledWith(
				expect.objectContaining({ err: new Error("status pages error"), monitorId: "monitor-1" }),
				"Error removing monitor from status pages"
			);
		});

		it("logs warning when status pages removal fails with non-Error", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const monitorStatsRepository = createMonitorStatsRepositoryMock();
			const statusPagesRepository = createStatusPagesRepositoryMock();
			const incidentsRepository = createIncidentsRepositoryMock();
			const geoChecksRepository = createGeoChecksRepositoryMock();

			const monitor = makeMonitor();
			(monitorsRepository.deleteById as jest.Mock).mockResolvedValue(monitor);
			(monitorStatsRepository.deleteByMonitorId as jest.Mock).mockResolvedValue({});
			(checksRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			(statusPagesRepository.removeMonitorFromStatusPages as jest.Mock).mockRejectedValue("oops");
			(incidentsRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			(geoChecksRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);

			const logger = createMockLogger();
			const { service } = createService({
				monitorsRepository,
				checksRepository,
				monitorStatsRepository,
				statusPagesRepository,
				incidentsRepository,
				geoChecksRepository,
				logger,
			});

			await service.deleteMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID });

			expect(logger.warn).toHaveBeenCalledWith(
				expect.objectContaining({ err: "oops", monitorId: "monitor-1" }),
				"Error removing monitor from status pages"
			);
		});

		it("logs warning when incidents deletion fails with Error", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const monitorStatsRepository = createMonitorStatsRepositoryMock();
			const statusPagesRepository = createStatusPagesRepositoryMock();
			const incidentsRepository = createIncidentsRepositoryMock();
			const geoChecksRepository = createGeoChecksRepositoryMock();

			const monitor = makeMonitor();
			(monitorsRepository.deleteById as jest.Mock).mockResolvedValue(monitor);
			(monitorStatsRepository.deleteByMonitorId as jest.Mock).mockResolvedValue({});
			(checksRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			(statusPagesRepository.removeMonitorFromStatusPages as jest.Mock).mockResolvedValue(0);
			(incidentsRepository.deleteByMonitorId as jest.Mock).mockRejectedValue(new Error("incidents error"));
			(geoChecksRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);

			const logger = createMockLogger();
			const { service } = createService({
				monitorsRepository,
				checksRepository,
				monitorStatsRepository,
				statusPagesRepository,
				incidentsRepository,
				geoChecksRepository,
				logger,
			});

			await service.deleteMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID });

			expect(logger.warn).toHaveBeenCalledWith(
				expect.objectContaining({ err: new Error("incidents error"), monitorId: "monitor-1" }),
				"Error deleting incidents for monitor"
			);
		});

		it("logs warning when incidents deletion fails with non-Error", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const monitorStatsRepository = createMonitorStatsRepositoryMock();
			const statusPagesRepository = createStatusPagesRepositoryMock();
			const incidentsRepository = createIncidentsRepositoryMock();
			const geoChecksRepository = createGeoChecksRepositoryMock();

			const monitor = makeMonitor();
			(monitorsRepository.deleteById as jest.Mock).mockResolvedValue(monitor);
			(monitorStatsRepository.deleteByMonitorId as jest.Mock).mockResolvedValue({});
			(checksRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			(statusPagesRepository.removeMonitorFromStatusPages as jest.Mock).mockResolvedValue(0);
			(incidentsRepository.deleteByMonitorId as jest.Mock).mockRejectedValue(null);
			(geoChecksRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);

			const logger = createMockLogger();
			const { service } = createService({
				monitorsRepository,
				checksRepository,
				monitorStatsRepository,
				statusPagesRepository,
				incidentsRepository,
				geoChecksRepository,
				logger,
			});

			await service.deleteMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID });

			expect(logger.warn).toHaveBeenCalledWith(
				expect.objectContaining({ err: null, monitorId: "monitor-1" }),
				"Error deleting incidents for monitor"
			);
		});

		it("logs warning when geo checks deletion fails with Error", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const monitorStatsRepository = createMonitorStatsRepositoryMock();
			const statusPagesRepository = createStatusPagesRepositoryMock();
			const incidentsRepository = createIncidentsRepositoryMock();
			const geoChecksRepository = createGeoChecksRepositoryMock();

			const monitor = makeMonitor();
			(monitorsRepository.deleteById as jest.Mock).mockResolvedValue(monitor);
			(monitorStatsRepository.deleteByMonitorId as jest.Mock).mockResolvedValue({});
			(checksRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			(statusPagesRepository.removeMonitorFromStatusPages as jest.Mock).mockResolvedValue(0);
			(incidentsRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			(geoChecksRepository.deleteByMonitorId as jest.Mock).mockRejectedValue(new Error("geo error"));

			const logger = createMockLogger();
			const { service } = createService({
				monitorsRepository,
				checksRepository,
				monitorStatsRepository,
				statusPagesRepository,
				incidentsRepository,
				geoChecksRepository,
				logger,
			});

			await service.deleteMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID });

			expect(logger.warn).toHaveBeenCalledWith(
				expect.objectContaining({ err: new Error("geo error"), monitorId: "monitor-1" }),
				"Error deleting geo checks for monitor"
			);
		});

		it("logs warning when geo checks deletion fails with non-Error", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const monitorStatsRepository = createMonitorStatsRepositoryMock();
			const statusPagesRepository = createStatusPagesRepositoryMock();
			const incidentsRepository = createIncidentsRepositoryMock();
			const geoChecksRepository = createGeoChecksRepositoryMock();

			const monitor = makeMonitor();
			(monitorsRepository.deleteById as jest.Mock).mockResolvedValue(monitor);
			(monitorStatsRepository.deleteByMonitorId as jest.Mock).mockResolvedValue({});
			(checksRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			(statusPagesRepository.removeMonitorFromStatusPages as jest.Mock).mockResolvedValue(0);
			(incidentsRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			(geoChecksRepository.deleteByMonitorId as jest.Mock).mockRejectedValue({ code: 500 });

			const logger = createMockLogger();
			const { service } = createService({
				monitorsRepository,
				checksRepository,
				monitorStatsRepository,
				statusPagesRepository,
				incidentsRepository,
				geoChecksRepository,
				logger,
			});

			await service.deleteMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID });

			expect(logger.warn).toHaveBeenCalledWith(
				expect.objectContaining({ err: { code: 500 }, monitorId: "monitor-1" }),
				"Error deleting geo checks for monitor"
			);
		});
	});

	describe("bulkDeleteMonitors", () => {
		const createChildRepositories = () => {
			const checksRepository = createChecksRepositoryMock();
			const monitorStatsRepository = createMonitorStatsRepositoryMock();
			const statusPagesRepository = createStatusPagesRepositoryMock();
			const geoChecksRepository = createGeoChecksRepositoryMock();
			const incidentsRepository = createIncidentsRepositoryMock();
			(checksRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			(monitorStatsRepository.deleteByMonitorId as jest.Mock).mockResolvedValue({});
			(statusPagesRepository.removeMonitorFromStatusPages as jest.Mock).mockResolvedValue(0);
			(geoChecksRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			(incidentsRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			return { checksRepository, monitorStatsRepository, statusPagesRepository, geoChecksRepository, incidentsRepository };
		};

		it("deletes the selected monitors with their associated data and jobs", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const children = createChildRepositories();
			const monitors = [makeMonitor({ id: "m1" }), makeMonitor({ id: "m2" })];
			(monitorsRepository.deleteByIds as jest.Mock).mockResolvedValue(monitors);
			const { service, jobQueue } = createService({ monitorsRepository, ...children });

			const result = await service.bulkDeleteMonitors({ teamId: TEAM_ID, monitorIds: ["m1", "m2"] });

			expect(result).toEqual({ deletedCount: 2, failedCount: 0 });
			expect(monitorsRepository.deleteByIds).toHaveBeenCalledWith(["m1", "m2"], TEAM_ID);
			expect(children.checksRepository.deleteByMonitorId).toHaveBeenCalledWith("m1");
			expect(children.checksRepository.deleteByMonitorId).toHaveBeenCalledWith("m2");
			expect(children.statusPagesRepository.removeMonitorFromStatusPages).toHaveBeenCalledTimes(2);
			expect(children.incidentsRepository.deleteByMonitorId).toHaveBeenCalledWith("m1", TEAM_ID);
			expect(children.geoChecksRepository.deleteByMonitorId).toHaveBeenCalledTimes(2);
			expect(children.monitorStatsRepository.deleteByMonitorId).toHaveBeenCalledTimes(2);
			expect(jobQueue.deleteJob).toHaveBeenCalledWith(monitors[0]);
			expect(jobQueue.deleteJob).toHaveBeenCalledWith(monitors[1]);
		});

		it("returns zero counts when no selected monitor belongs to the team", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.deleteByIds as jest.Mock).mockResolvedValue([]);
			const { service, jobQueue } = createService({ monitorsRepository });

			const result = await service.bulkDeleteMonitors({ teamId: TEAM_ID, monitorIds: ["m1"] });

			expect(result).toEqual({ deletedCount: 0, failedCount: 0 });
			expect(jobQueue.deleteJob).not.toHaveBeenCalled();
		});

		it("still deletes the job when a child deletion fails", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const children = createChildRepositories();
			(children.checksRepository.deleteByMonitorId as jest.Mock).mockRejectedValue(new Error("fail"));
			(monitorsRepository.deleteByIds as jest.Mock).mockResolvedValue([makeMonitor({ id: "m1" })]);
			const logger = createMockLogger();
			const { service, jobQueue } = createService({ monitorsRepository, ...children, logger });

			const result = await service.bulkDeleteMonitors({ teamId: TEAM_ID, monitorIds: ["m1"] });

			expect(result).toEqual({ deletedCount: 1, failedCount: 0 });
			expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ monitorId: "m1" }), "Error deleting checks for monitor");
			expect(jobQueue.deleteJob).toHaveBeenCalledTimes(1);
		});

		it("returns failedCount and logs errors when job deletions reject", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const children = createChildRepositories();
			const monitors = [makeMonitor({ id: "m1" }), makeMonitor({ id: "m2" }), makeMonitor({ id: "m3" })];
			(monitorsRepository.deleteByIds as jest.Mock).mockResolvedValue(monitors);
			const jobQueue = createJobQueueMock();
			(jobQueue.deleteJob as jest.Mock)
				.mockRejectedValueOnce(new Error("Queue failure 1"))
				.mockResolvedValueOnce(undefined)
				.mockRejectedValueOnce(new Error("Queue failure 2"));
			const logger = createMockLogger();
			const { service } = createService({ monitorsRepository, ...children, jobQueue, logger });

			const result = await service.bulkDeleteMonitors({ teamId: TEAM_ID, monitorIds: ["m1", "m2", "m3"] });

			expect(result).toEqual({ deletedCount: 3, failedCount: 2 });
			expect(logger.error).toHaveBeenCalledTimes(2);
			expect(logger.error).toHaveBeenCalledWith(
				{ err: new Error("Queue failure 1"), monitorId: "m1" },
				"Failed to clean up job or associated records for monitor during bulk delete"
			);
			expect(logger.error).toHaveBeenCalledWith(
				{ err: new Error("Queue failure 2"), monitorId: "m3" },
				"Failed to clean up job or associated records for monitor during bulk delete"
			);
		});
	});

	describe("deleteAllMonitors", () => {
		it("deletes all monitors and associated data", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const monitorStatsRepository = createMonitorStatsRepositoryMock();
			const statusPagesRepository = createStatusPagesRepositoryMock();
			const geoChecksRepository = createGeoChecksRepositoryMock();

			const incidentsRepository = createIncidentsRepositoryMock();

			const monitors = [makeMonitor({ id: "m1" }), makeMonitor({ id: "m2" })];
			(monitorsRepository.deleteByTeamId as jest.Mock).mockResolvedValue({ monitors, deletedCount: 2 });
			(checksRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			(geoChecksRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			(statusPagesRepository.removeMonitorFromStatusPages as jest.Mock).mockResolvedValue(0);
			(monitorStatsRepository.deleteByMonitorId as jest.Mock).mockResolvedValue({});
			(incidentsRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);

			const { service, jobQueue } = createService({
				monitorsRepository,
				checksRepository,
				monitorStatsRepository,
				statusPagesRepository,
				geoChecksRepository,
				incidentsRepository,
			});

			const result = await service.deleteAllMonitors({ teamId: TEAM_ID });

			expect(result).toBe(2);
			expect(jobQueue.deleteJob).toHaveBeenCalledTimes(2);
			expect(checksRepository.deleteByMonitorId).toHaveBeenCalledTimes(2);
			expect(geoChecksRepository.deleteByMonitorId).toHaveBeenCalledTimes(2);
			expect(statusPagesRepository.removeMonitorFromStatusPages).toHaveBeenCalledTimes(2);
			expect(monitorStatsRepository.deleteByMonitorId).toHaveBeenCalledTimes(2);
			expect(incidentsRepository.deleteByMonitorId).toHaveBeenCalledTimes(2);
		});

		it("logs a per-child warning and continues when a child deletion fails with Error", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const monitorStatsRepository = createMonitorStatsRepositoryMock();
			const statusPagesRepository = createStatusPagesRepositoryMock();
			const geoChecksRepository = createGeoChecksRepositoryMock();
			const incidentsRepository = createIncidentsRepositoryMock();

			const monitors = [makeMonitor({ id: "m1" })];
			(monitorsRepository.deleteByTeamId as jest.Mock).mockResolvedValue({ monitors, deletedCount: 1 });
			(checksRepository.deleteByMonitorId as jest.Mock).mockRejectedValue(new Error("fail"));
			(geoChecksRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			(statusPagesRepository.removeMonitorFromStatusPages as jest.Mock).mockResolvedValue(0);
			(monitorStatsRepository.deleteByMonitorId as jest.Mock).mockResolvedValue({});
			(incidentsRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);

			const logger = createMockLogger();
			const { service, jobQueue } = createService({
				monitorsRepository,
				checksRepository,
				monitorStatsRepository,
				statusPagesRepository,
				geoChecksRepository,
				incidentsRepository,
				logger,
			});

			const result = await service.deleteAllMonitors({ teamId: TEAM_ID });

			expect(result).toBe(1);
			expect(logger.warn).toHaveBeenCalledWith(
				expect.objectContaining({ err: new Error("fail"), monitorId: "m1" }),
				"Error deleting checks for monitor"
			);
			expect(jobQueue.deleteJob).toHaveBeenCalledTimes(1);
		});

		it("logs warning when scheduler job deletion fails with non-Error", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const checksRepository = createChecksRepositoryMock();
			const monitorStatsRepository = createMonitorStatsRepositoryMock();
			const statusPagesRepository = createStatusPagesRepositoryMock();
			const geoChecksRepository = createGeoChecksRepositoryMock();
			const incidentsRepository = createIncidentsRepositoryMock();

			const monitors = [makeMonitor({ id: "m1" })];
			(monitorsRepository.deleteByTeamId as jest.Mock).mockResolvedValue({ monitors, deletedCount: 1 });
			(checksRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			(geoChecksRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			(statusPagesRepository.removeMonitorFromStatusPages as jest.Mock).mockResolvedValue(0);
			(monitorStatsRepository.deleteByMonitorId as jest.Mock).mockResolvedValue({});
			(incidentsRepository.deleteByMonitorId as jest.Mock).mockResolvedValue(0);
			// deleteJob throws non-Error
			const jobQueue = createJobQueueMock();
			(jobQueue.deleteJob as jest.Mock).mockRejectedValue("string error");

			const logger = createMockLogger();
			const service = new MonitorService({
				scheduler: jobQueue as any,
				logger: logger as any,
				games: {} as any,
				monitorsRepository,
				checksRepository,
				checkRollupsRepository: createCheckRollupsRepositoryMock(),
				geoChecksRepository,
				dockerLogsRepository: createDockerLogsRepositoryMock(),
				monitorStatsRepository,
				statusPagesRepository,
				incidentsRepository,
				maintenanceWindowsRepository: createMaintenanceWindowsRepositoryMock(),
				encryptionService: createEncryptionServiceMock(),
			});

			const result = await service.deleteAllMonitors({ teamId: TEAM_ID });

			expect(result).toBe(1);
			expect(logger.warn).toHaveBeenCalledWith(
				expect.objectContaining({ err: "string error", monitorId: "m1" }),
				"Error deleting associated records for monitor"
			);
		});

		it("handles empty monitors array", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.deleteByTeamId as jest.Mock).mockResolvedValue({ monitors: [], deletedCount: 0 });
			const { service } = createService({ monitorsRepository });

			const result = await service.deleteAllMonitors({ teamId: TEAM_ID });
			expect(result).toBe(0);
		});
	});

	describe("exportMonitorsToJSON", () => {
		it("returns monitors when found", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const monitors = [makeMonitor({ id: "m1" })];
			(monitorsRepository.findByTeamId as jest.Mock).mockResolvedValue(monitors);
			const { service } = createService({ monitorsRepository });

			const result = await service.exportMonitorsToJSON({ teamId: TEAM_ID });
			expect(result).toEqual(monitors);
		});

		it("adds each monitor's stored headers", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findByTeamId as jest.Mock).mockResolvedValue([
				makeMonitor({ id: "m1", headerKeys: ["X-Api-Key"] }),
				makeMonitor({ id: "m2" }),
			]);
			(monitorsRepository.findHeadersByTeamId as jest.Mock).mockResolvedValue([{ id: "m1", headers: [{ key: "X-Api-Key", value: "abc" }] }]);
			const { service } = createService({ monitorsRepository });

			const result = await service.exportMonitorsToJSON({ teamId: TEAM_ID });

			expect(monitorsRepository.findHeadersByTeamId).toHaveBeenCalledWith(TEAM_ID);
			expect(result.map((monitor) => [monitor.id, monitor.headers])).toEqual([
				["m1", [{ key: "X-Api-Key", value: "abc" }]],
				["m2", undefined],
			]);
		});

		it("adds each stored secret to its monitor", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findByTeamId as jest.Mock).mockResolvedValue([
				makeMonitor({ id: "m1", secretSet: true }),
				makeMonitor({ id: "m2", secretSet: true }),
				makeMonitor({ id: "m3" }),
			]);
			(monitorsRepository.findSecretsByTeamId as jest.Mock).mockResolvedValue([
				{ id: "m2", secret: "second" },
				{ id: "m1", secret: "first" },
			]);
			const { service } = createService({ monitorsRepository });

			const result = await service.exportMonitorsToJSON({ teamId: TEAM_ID });

			expect(monitorsRepository.findSecretsByTeamId).toHaveBeenCalledWith(TEAM_ID);
			expect(result.map((monitor) => [monitor.id, monitor.secret])).toEqual([
				["m1", "first"],
				["m2", "second"],
				["m3", undefined],
			]);
		});

		it("adds each stored Docker TLS key to its monitor, decrypted", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findByTeamId as jest.Mock).mockResolvedValue([
				makeMonitor({ id: "m1", type: "docker", dockerTlsKeySet: true }),
				makeMonitor({ id: "m2" }),
			]);
			(monitorsRepository.findDockerTlsKeysByTeamId as jest.Mock).mockResolvedValue([{ id: "m1", dockerTlsKey: "enc:key-pem" }]);
			const encryptionService = createEncryptionServiceMock();
			const { service } = createService({ monitorsRepository, encryptionService });

			const result = await service.exportMonitorsToJSON({ teamId: TEAM_ID });

			expect(monitorsRepository.findDockerTlsKeysByTeamId).toHaveBeenCalledWith(TEAM_ID);
			expect(encryptionService.decrypt).toHaveBeenCalledWith("enc:key-pem");
			expect(result.map((monitor) => [monitor.id, monitor.dockerTlsKey])).toEqual([
				["m1", "key-pem"],
				["m2", undefined],
			]);
		});

		it("rejects with a 422 when a key is stored and encryption is not configured", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findByTeamId as jest.Mock).mockResolvedValue([makeMonitor({ id: "m1", type: "docker", dockerTlsKeySet: true })]);
			(monitorsRepository.findDockerTlsKeysByTeamId as jest.Mock).mockResolvedValue([{ id: "m1", dockerTlsKey: "enc:key-pem" }]);
			const encryptionService = createEncryptionServiceMock({ isConfigured: jest.fn(() => false) as any });
			const { service } = createService({ monitorsRepository, encryptionService });

			await expect(service.exportMonitorsToJSON({ teamId: TEAM_ID })).rejects.toMatchObject({ definition: monitorErrors.encryptionKeyMissing });
			expect(encryptionService.decrypt).not.toHaveBeenCalled();
		});

		it("exports without encryption configured when no key is stored", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findByTeamId as jest.Mock).mockResolvedValue([makeMonitor({ id: "m1" })]);
			const encryptionService = createEncryptionServiceMock({ isConfigured: jest.fn(() => false) as any });
			const { service } = createService({ monitorsRepository, encryptionService });

			const result = await service.exportMonitorsToJSON({ teamId: TEAM_ID });

			expect(result).toHaveLength(1);
		});

		it("throws when monitors array is empty", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findByTeamId as jest.Mock).mockResolvedValue([]);
			const { service } = createService({ monitorsRepository });

			await expect(service.exportMonitorsToJSON({ teamId: TEAM_ID })).rejects.toMatchObject({ definition: monitorErrors.nothingToExport });
		});
	});

	describe("importMonitorsFromJSON", () => {
		it("imports monitors and returns count", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const importedMonitors = [
				{ name: "Test 1", type: "http", url: "https://example.com", interval: 60000 },
				{ name: "Test 2", type: "ping", url: "https://test.com", interval: 30000 },
			];
			const createdMonitors = [makeMonitor({ id: "new1" }), makeMonitor({ id: "new2" })];
			(monitorsRepository.createMonitors as jest.Mock).mockResolvedValue(createdMonitors);
			const { service } = createService({ monitorsRepository });

			const result = await service.importMonitorsFromJSON({
				teamId: TEAM_ID,
				userId: USER_ID,
				monitors: importedMonitors as any,
			});

			expect(result.imported).toBe(2);
			expect(result.errors).toEqual([]);
		});

		it("cleans monitor fields before creating", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const createdMonitors = [makeMonitor({ id: "new1" })];
			(monitorsRepository.createMonitors as jest.Mock).mockResolvedValue(createdMonitors);
			const { service } = createService({ monitorsRepository });

			await service.importMonitorsFromJSON({
				teamId: TEAM_ID,
				userId: USER_ID,
				monitors: [{ name: "Test", type: "http", url: "https://example.com", interval: 60000 }] as any,
			});

			const callArg = (monitorsRepository.createMonitors as jest.Mock).mock.calls[0]![0] as any[];
			expect(callArg[0]).toMatchObject({
				teamId: TEAM_ID,
				userId: USER_ID,
				id: "",
				recentChecks: [],
				createdAt: "",
				updatedAt: "",
			});
		});
	});
});

describe("MonitorService — Docker TLS credentials", () => {
	const KEY_PEM = "-----BEGIN PRIVATE KEY-----\nkey\n-----END PRIVATE KEY-----";
	const tlsBody = { type: "docker" as const, url: "tcp://host:2376", dockerTlsCa: "ca-pem", dockerTlsCert: "cert-pem", dockerTlsKey: KEY_PEM };

	const expectAppError = async (fn: () => Promise<unknown>, status: number, message: string | RegExp) => {
		let caught: unknown;
		try {
			await fn();
		} catch (error) {
			caught = error;
		}
		expect(caught).toBeInstanceOf(AppError);
		expect((caught as AppError).status).toBe(status);
		expect((caught as AppError).message).toMatch(message);
	};

	describe("createMonitor", () => {
		it("encrypts the key and sets dockerTlsKeySet for a TLS url", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.create as jest.Mock).mockResolvedValue(makeMonitor({ type: "docker" }));
			const encryptionService = createEncryptionServiceMock();
			const { service } = createService({ monitorsRepository, encryptionService });

			await service.createMonitor(TEAM_ID, USER_ID, makeMonitor(tlsBody) as any);

			expect(encryptionService.encrypt).toHaveBeenCalledWith(KEY_PEM);
			expect(monitorsRepository.create).toHaveBeenCalledWith(
				expect.objectContaining({ dockerTlsCa: "ca-pem", dockerTlsCert: "cert-pem", dockerTlsKey: `enc:${KEY_PEM}`, dockerTlsKeySet: true }),
				TEAM_ID,
				USER_ID
			);
		});

		it("does not encrypt anything for a socket url and leaves dockerTlsKeySet false", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.create as jest.Mock).mockResolvedValue(makeMonitor({ type: "docker" }));
			const encryptionService = createEncryptionServiceMock();
			const { service } = createService({ monitorsRepository, encryptionService });

			await service.createMonitor(TEAM_ID, USER_ID, makeMonitor({ type: "docker", url: "unix:///var/run/docker.sock" }) as any);

			expect(encryptionService.encrypt).not.toHaveBeenCalled();
			const [created] = (monitorsRepository.create as jest.Mock).mock.calls[0] as [Record<string, unknown>];
			expect(created.dockerTlsKeySet).toBe(false);
			expect(created.dockerTlsKey).toBeUndefined();
		});

		it("drops TLS fields for a tcp url with TLS turned off", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.create as jest.Mock).mockResolvedValue(makeMonitor({ type: "docker" }));
			const encryptionService = createEncryptionServiceMock();
			const { service } = createService({ monitorsRepository, encryptionService });

			await service.createMonitor(TEAM_ID, USER_ID, makeMonitor({ ...tlsBody, dockerTlsEnabled: false }) as any);

			expect(encryptionService.encrypt).not.toHaveBeenCalled();
			const [created] = (monitorsRepository.create as jest.Mock).mock.calls[0] as [Record<string, unknown>];
			expect(created).toMatchObject({ dockerTlsEnabled: false, dockerTlsKeySet: false });
			expect(created.dockerTlsCa).toBeUndefined();
			expect(created.dockerTlsCert).toBeUndefined();
			expect(created.dockerTlsKey).toBeUndefined();
		});

		it("ignores TLS fields on non-docker monitors", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.create as jest.Mock).mockResolvedValue(makeMonitor());
			const encryptionService = createEncryptionServiceMock();
			const { service } = createService({ monitorsRepository, encryptionService });

			await service.createMonitor(TEAM_ID, USER_ID, makeMonitor({ dockerTlsKey: KEY_PEM }) as any);

			expect(encryptionService.encrypt).not.toHaveBeenCalled();
			expect(monitorsRepository.create).toHaveBeenCalledWith(expect.objectContaining({ dockerTlsKey: KEY_PEM }), TEAM_ID, USER_ID);
		});

		it("rejects with a 422 naming ENCRYPTION_KEY when encryption is not configured", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const encryptionService = createEncryptionServiceMock({ isConfigured: jest.fn(() => false) as any });
			const { service } = createService({ monitorsRepository, encryptionService });

			await expectAppError(() => service.createMonitor(TEAM_ID, USER_ID, makeMonitor(tlsBody) as any), 422, /ENCRYPTION_KEY/);
			expect(encryptionService.encrypt).not.toHaveBeenCalled();
			expect(monitorsRepository.create).not.toHaveBeenCalled();
		});
	});

	describe("editMonitor", () => {
		it("keeps the stored key when the key field is blank", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor({ type: "docker", dockerTlsKeySet: true }));
			(monitorsRepository.updateById as jest.Mock).mockResolvedValue(makeMonitor({ type: "docker" }));
			const encryptionService = createEncryptionServiceMock();
			const { service } = createService({ monitorsRepository, encryptionService });

			await service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: { ...tlsBody, dockerTlsKey: "" } });

			expect(encryptionService.encrypt).not.toHaveBeenCalled();
			const [, , patch] = (monitorsRepository.updateById as jest.Mock).mock.calls[0] as [string, string, Record<string, unknown>];
			expect(patch).not.toHaveProperty("dockerTlsKey");
			expect(patch).not.toHaveProperty("dockerTlsKeySet");
			expect(patch).toMatchObject({ dockerTlsCa: "ca-pem", dockerTlsCert: "cert-pem" });
		});

		it("rejects a blank key with a 422 when no key is stored", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor({ type: "docker", dockerTlsKeySet: false }));
			const { service } = createService({ monitorsRepository });

			await expectAppError(
				() => service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: { ...tlsBody, dockerTlsKey: "" } }),
				422,
				monitorErrors.dockerTlsKeyRequired.description
			);
			expect(monitorsRepository.updateById).not.toHaveBeenCalled();
		});

		it("turns TLS off without a stored key and drops the TLS fields", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor({ type: "docker", dockerTlsKeySet: false }));
			(monitorsRepository.updateById as jest.Mock).mockResolvedValue(makeMonitor({ type: "docker" }));
			const { service } = createService({ monitorsRepository });

			await service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: { ...tlsBody, dockerTlsKey: "", dockerTlsEnabled: false } });

			const [, , patch] = (monitorsRepository.updateById as jest.Mock).mock.calls[0] as [string, string, Record<string, unknown>];
			expect(patch).toMatchObject({ dockerTlsEnabled: false, dockerTlsKeySet: false });
			expect(patch.dockerTlsCa).toBeUndefined();
			expect(patch.dockerTlsCert).toBeUndefined();
			expect(monitorsRepository.updateById).toHaveBeenCalledWith(MONITOR_ID, TEAM_ID, expect.anything(), {
				unsetProxyId: false,
				unsetDockerTls: true,
				unsetSecret: true,
			});
		});

		it("turns TLS back on when credentials are sent without the switch", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.updateById as jest.Mock).mockResolvedValue(makeMonitor({ type: "docker" }));
			const { service } = createService({ monitorsRepository });

			await service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: { ...tlsBody } });

			expect(monitorsRepository.updateById).toHaveBeenCalledWith(MONITOR_ID, TEAM_ID, expect.objectContaining({ dockerTlsEnabled: true }), {
				unsetProxyId: false,
				unsetDockerTls: false,
				unsetSecret: true,
			});
		});

		it("rejects turning TLS back on with a 422 when no key is stored", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor({ type: "docker", dockerTlsEnabled: false, dockerTlsKeySet: false }));
			const { service } = createService({ monitorsRepository });

			await expectAppError(
				() => service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: { ...tlsBody, dockerTlsKey: "", dockerTlsEnabled: true } }),
				422,
				monitorErrors.dockerTlsKeyRequired.description
			);
			expect(monitorsRepository.updateById).not.toHaveBeenCalled();
		});

		it("encrypts a replacement key without reading the stored monitor", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.updateById as jest.Mock).mockResolvedValue(makeMonitor({ type: "docker" }));
			const encryptionService = createEncryptionServiceMock();
			const { service } = createService({ monitorsRepository, encryptionService });

			await service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: tlsBody });

			expect(monitorsRepository.findById).not.toHaveBeenCalled();
			expect(monitorsRepository.updateById).toHaveBeenCalledWith(
				MONITOR_ID,
				TEAM_ID,
				expect.objectContaining({ dockerTlsKey: `enc:${KEY_PEM}`, dockerTlsKeySet: true }),
				{ unsetProxyId: false, unsetDockerTls: false, unsetSecret: true }
			);
		});

		it("encrypts a replacement key when the body omits the url", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.updateById as jest.Mock).mockResolvedValue(makeMonitor({ type: "docker" }));
			const encryptionService = createEncryptionServiceMock();
			const { service } = createService({ monitorsRepository, encryptionService });

			await service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: { type: "docker", dockerTlsKey: KEY_PEM } });

			expect(encryptionService.encrypt).toHaveBeenCalledWith(KEY_PEM);
			expect(monitorsRepository.updateById).toHaveBeenCalledWith(
				MONITOR_ID,
				TEAM_ID,
				expect.objectContaining({ dockerTlsKey: `enc:${KEY_PEM}`, dockerTlsKeySet: true }),
				{ unsetProxyId: false, unsetDockerTls: false, unsetSecret: false }
			);
		});

		it("clears dockerTlsKeySet when the url changes back to a socket", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.updateById as jest.Mock).mockResolvedValue(makeMonitor({ type: "docker" }));
			const encryptionService = createEncryptionServiceMock();
			const { service } = createService({ monitorsRepository, encryptionService });

			await service.editMonitor({
				teamId: TEAM_ID,
				monitorId: MONITOR_ID,
				body: { type: "docker", url: "unix:///var/run/docker.sock", dockerTlsKey: KEY_PEM },
			});

			expect(encryptionService.encrypt).not.toHaveBeenCalled();
			expect(monitorsRepository.findById).not.toHaveBeenCalled();
			const [, , patch] = (monitorsRepository.updateById as jest.Mock).mock.calls[0] as [string, string, Record<string, unknown>];
			expect(patch.dockerTlsKeySet).toBe(false);
			expect(patch.dockerTlsKey).toBeUndefined();
			expect(monitorsRepository.updateById).toHaveBeenCalledWith(MONITOR_ID, TEAM_ID, expect.anything(), {
				unsetProxyId: false,
				unsetDockerTls: true,
				unsetSecret: true,
			});
		});

		it("rejects with a 422 naming ENCRYPTION_KEY when encryption is not configured", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const encryptionService = createEncryptionServiceMock({ isConfigured: jest.fn(() => false) as any });
			const { service } = createService({ monitorsRepository, encryptionService });

			await expectAppError(() => service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: tlsBody }), 422, /ENCRYPTION_KEY/);
			expect(monitorsRepository.updateById).not.toHaveBeenCalled();
		});
	});

	describe("createMonitors", () => {
		const makeTlsMonitor = () =>
			makeMonitor({ type: "docker", url: "tcp://host:2376", dockerTlsCa: "ca-pem", dockerTlsCert: "cert-pem", dockerTlsKey: KEY_PEM });

		it("encrypts the key of a TLS Docker monitor and flags it", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.createMonitors as jest.Mock).mockResolvedValue([makeMonitor()]);
			const encryptionService = createEncryptionServiceMock();
			const { service } = createService({ monitorsRepository, encryptionService });

			await service.createMonitors([makeTlsMonitor(), makeMonitor({ id: "m2" })] as any);

			const [created] = (monitorsRepository.createMonitors as jest.Mock).mock.calls[0] as [Record<string, unknown>[]];
			expect(encryptionService.encrypt).toHaveBeenCalledTimes(1);
			expect(encryptionService.encrypt).toHaveBeenCalledWith(KEY_PEM);
			expect(created[0]).toMatchObject({ dockerTlsCa: "ca-pem", dockerTlsCert: "cert-pem", dockerTlsKey: `enc:${KEY_PEM}`, dockerTlsKeySet: true });
			expect(created[1]).not.toHaveProperty("dockerTlsKeySet");
		});

		it("rejects with a 422 naming ENCRYPTION_KEY and creates nothing when encryption is not configured", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const encryptionService = createEncryptionServiceMock({ isConfigured: jest.fn(() => false) as any });
			const { service } = createService({ monitorsRepository, encryptionService });

			await expectAppError(() => service.createMonitors([makeTlsMonitor()] as any), 422, /ENCRYPTION_KEY/);
			expect(monitorsRepository.createMonitors).not.toHaveBeenCalled();
		});
	});

	describe("importMonitorsFromJSON", () => {
		it("stores an imported TLS Docker monitor with its key encrypted", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.createMonitors as jest.Mock).mockResolvedValue([makeMonitor()]);
			const encryptionService = createEncryptionServiceMock();
			const { service } = createService({ monitorsRepository, encryptionService });

			const imported = {
				name: "Docker TLS",
				type: "docker",
				url: "tcp://host:2376",
				dockerTlsCa: "ca-pem",
				dockerTlsCert: "cert-pem",
				dockerTlsKey: KEY_PEM,
			};

			await service.importMonitorsFromJSON({ teamId: TEAM_ID, userId: USER_ID, monitors: [imported] as any });

			const [created] = (monitorsRepository.createMonitors as jest.Mock).mock.calls[0] as [Record<string, unknown>[]];
			expect(encryptionService.encrypt).toHaveBeenCalledWith(KEY_PEM);
			expect(created[0]).toMatchObject({ teamId: TEAM_ID, dockerTlsKey: `enc:${KEY_PEM}`, dockerTlsKeySet: true });
		});
	});

	describe("editMonitor for Capture hosts", () => {
		const captureUrl = "http://capture:59232/api/v1/metrics/docker";

		it("rejects a url change to Capture with a 422 when no secret is stored or provided", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor({ type: "docker", url: "unix:///var/run/docker.sock" }));
			const { service } = createService({ monitorsRepository });

			await expectAppError(
				() => service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: { type: "docker", url: captureUrl } }),
				422,
				monitorErrors.captureSecretRequired.description
			);
			expect(monitorsRepository.updateById).not.toHaveBeenCalled();
		});

		it("keeps the stored secret and disables logs when only the url changes to Capture", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor({ type: "docker", secretSet: true, dockerLogsEnabled: true }));
			(monitorsRepository.updateById as jest.Mock).mockResolvedValue(makeMonitor({ type: "docker" }));
			const { service } = createService({ monitorsRepository });

			await service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: { type: "docker", url: captureUrl } });

			const [, , patch] = (monitorsRepository.updateById as jest.Mock).mock.calls[0] as [string, string, Record<string, unknown>];
			expect(patch).not.toHaveProperty("secret");
			expect(patch.dockerLogsEnabled).toBe(false);
		});

		it("keeps the stored secret when a blank one is sent against a stored Capture url", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor({ type: "docker", url: captureUrl, secretSet: true }));
			(monitorsRepository.updateById as jest.Mock).mockResolvedValue(makeMonitor({ type: "docker" }));
			const { service } = createService({ monitorsRepository });

			await service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: { type: "docker", secret: " " } });

			expect(monitorsRepository.findById).not.toHaveBeenCalled();
			const [, , patch, options] = (monitorsRepository.updateById as jest.Mock).mock.calls[0] as [string, string, Record<string, unknown>, unknown];
			expect(patch).not.toHaveProperty("secret");
			expect(patch).not.toHaveProperty("secretSet");
			expect(options).toEqual({ unsetProxyId: false, unsetDockerTls: false, unsetSecret: false });
		});

		it("rejects clearSecret against a stored Capture url with a 422", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor({ type: "docker", url: captureUrl, secretSet: true }));
			const { service } = createService({ monitorsRepository });

			await expectAppError(
				() => service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: { type: "docker", clearSecret: true } }),
				422,
				monitorErrors.captureSecretRequired.description
			);
			expect(monitorsRepository.updateById).not.toHaveBeenCalled();
		});

		it("rejects clearSecret sent with a Capture url with a 422", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor({ type: "docker", url: captureUrl, secretSet: true }));
			const { service } = createService({ monitorsRepository });

			await expectAppError(
				() => service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: { type: "docker", url: captureUrl, clearSecret: true } }),
				422,
				monitorErrors.captureSecretRequired.description
			);
			expect(monitorsRepository.updateById).not.toHaveBeenCalled();
		});

		it("accepts clearSecret on a docker monitor whose stored host is a socket", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor({ type: "docker", url: "unix:///var/run/docker.sock" }));
			(monitorsRepository.updateById as jest.Mock).mockResolvedValue(makeMonitor({ type: "docker" }));
			const { service } = createService({ monitorsRepository });

			await service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: { type: "docker", clearSecret: true } });

			expect(monitorsRepository.updateById).toHaveBeenCalledWith(
				MONITOR_ID,
				TEAM_ID,
				{ secretSet: false },
				{ unsetProxyId: false, unsetDockerTls: false, unsetSecret: true }
			);
		});

		it("removes the secret without reading the stored monitor when the url changes to a socket", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.updateById as jest.Mock).mockResolvedValue(makeMonitor({ type: "docker" }));
			const { service } = createService({ monitorsRepository });

			await service.editMonitor({
				teamId: TEAM_ID,
				monitorId: MONITOR_ID,
				body: { type: "docker", url: "unix:///var/run/docker.sock", secret: "stale-capture-secret" },
			});

			expect(monitorsRepository.findById).not.toHaveBeenCalled();
			const [, , patch, options] = (monitorsRepository.updateById as jest.Mock).mock.calls[0] as [
				string,
				string,
				Record<string, unknown>,
				Record<string, unknown>,
			];
			expect(patch).not.toHaveProperty("secret");
			expect(patch).not.toHaveProperty("clearSecret");
			expect(patch.secretSet).toBe(false);
			expect(options.unsetSecret).toBe(true);
		});

		it("accepts a new secret for a stored Capture url with none stored", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor({ type: "docker", url: captureUrl, secretSet: false }));
			(monitorsRepository.updateById as jest.Mock).mockResolvedValue(makeMonitor({ type: "docker" }));
			const { service } = createService({ monitorsRepository });

			await service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: { type: "docker", secret: "new-secret" } });

			const [, , patch] = (monitorsRepository.updateById as jest.Mock).mock.calls[0] as [string, string, Record<string, unknown>];
			expect(patch.secret).toBe("new-secret");
			expect(patch.secretSet).toBe(true);
		});
	});
});

describe("MonitorService — heartbeat monitors", () => {
	const importHeartbeats = async (service: MonitorService, monitors: Record<string, unknown>[]) =>
		service.importMonitorsFromJSON({ teamId: TEAM_ID, userId: USER_ID, monitors: monitors as any });

	describe("createMonitor", () => {
		it("keeps the slug and clears probe-only settings", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.create as jest.Mock).mockResolvedValue(makeMonitor({ type: "heartbeat" }));
			const { service } = createService({ monitorsRepository });

			await service.createMonitor(TEAM_ID, USER_ID, {
				...makeMonitor({ type: "heartbeat", url: "https://ignored.example" }),
				heartbeatSlug: "backup",
				geoCheckEnabled: true,
				proxyMode: "custom",
				proxyId: "64b7a1f2c9e77a001a2b3c4d",
			} as any);

			const createdBody = (monitorsRepository.create as jest.Mock).mock.calls[0][0] as Record<string, unknown>;
			expect(createdBody).toMatchObject({ heartbeatSlug: "backup", url: "", geoCheckEnabled: false, proxyMode: "none" });
			expect(createdBody.proxyId).toBeUndefined();
			expect(createdBody).not.toHaveProperty("heartbeatToken");
		});

		it("strips a slug from other monitor types", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.create as jest.Mock).mockResolvedValue(makeMonitor());
			const { service } = createService({ monitorsRepository });

			await service.createMonitor(TEAM_ID, USER_ID, { ...makeMonitor(), heartbeatSlug: "backup" } as any);

			const createdBody = (monitorsRepository.create as jest.Mock).mock.calls[0][0] as Record<string, unknown>;
			expect(createdBody).not.toHaveProperty("heartbeatSlug");
		});
	});

	describe("importMonitorsFromJSON", () => {
		it("fills a missing slug from the name and keeps a given one", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.createMonitors as jest.Mock).mockResolvedValue([makeMonitor({ id: "new1" }), makeMonitor({ id: "new2" })]);
			const { service } = createService({ monitorsRepository });

			await importHeartbeats(service, [
				{ name: "Nightly Backup", type: "heartbeat", url: "", interval: 3600000 },
				{ name: "Report", type: "heartbeat", url: "", interval: 86400000, heartbeatSlug: "weekly-report" },
			]);

			const callArg = (monitorsRepository.createMonitors as jest.Mock).mock.calls[0]![0] as any[];
			expect(callArg.map((m) => m.heartbeatSlug)).toEqual(["nightly-backup", "weekly-report"]);
			expect(callArg.every((m) => !("heartbeatToken" in m))).toBe(true);
		});

		it("checks the team's existing slugs in one query", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.createMonitors as jest.Mock).mockResolvedValue([makeMonitor({ id: "new1" }), makeMonitor({ id: "new2" })]);
			const { service } = createService({ monitorsRepository });

			await importHeartbeats(service, [
				{ name: "a", type: "heartbeat", url: "", interval: 60000 },
				{ name: "b", type: "heartbeat", url: "", interval: 60000 },
			]);

			expect(monitorsRepository.findExistingHeartbeatSlugs).toHaveBeenCalledTimes(1);
			expect(monitorsRepository.findExistingHeartbeatSlugs).toHaveBeenCalledWith(TEAM_ID, ["a", "b"]);
		});

		it("rejects a slug used twice in the file without creating anything", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			const { service } = createService({ monitorsRepository });

			await expect(
				importHeartbeats(service, [
					{ name: "Backup", type: "heartbeat", url: "", interval: 60000 },
					{ name: "backup", type: "heartbeat", url: "", interval: 60000 },
				])
			).rejects.toMatchObject({ definition: monitorErrors.heartbeatSlugTaken });
			expect(monitorsRepository.createMonitors).not.toHaveBeenCalled();
		});

		it("rejects a slug the team already uses without creating anything", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findExistingHeartbeatSlugs as jest.Mock).mockResolvedValue(["backup"]);
			const { service } = createService({ monitorsRepository });

			await expect(importHeartbeats(service, [{ name: "Backup", type: "heartbeat", url: "", interval: 60000 }])).rejects.toMatchObject({
				definition: monitorErrors.heartbeatSlugTaken,
				message: "Slugs already in use: backup",
			});
			expect(monitorsRepository.createMonitors).not.toHaveBeenCalled();
		});
	});

	describe("editMonitor", () => {
		it("drops type from the patch so a monitor's type never changes", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.updateById as jest.Mock).mockResolvedValue(makeMonitor());
			const { service } = createService({ monitorsRepository });

			await service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: { type: "heartbeat", name: "x" } });

			expect(monitorsRepository.updateById).toHaveBeenCalledWith(
				MONITOR_ID,
				TEAM_ID,
				{ name: "x" },
				{ unsetProxyId: false, unsetDockerTls: false, unsetSecret: false }
			);
		});

		it("passes a slug through for a heartbeat monitor", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor({ type: "heartbeat" }));
			(monitorsRepository.updateById as jest.Mock).mockResolvedValue(makeMonitor({ type: "heartbeat" }));
			const { service } = createService({ monitorsRepository });

			await service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: { heartbeatSlug: "backup" } });

			expect(monitorsRepository.updateById).toHaveBeenCalledWith(
				MONITOR_ID,
				TEAM_ID,
				{ heartbeatSlug: "backup" },
				{ unsetProxyId: false, unsetDockerTls: false, unsetSecret: false }
			);
		});

		it("strips a slug from other monitor types", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.findById as jest.Mock).mockResolvedValue(makeMonitor());
			(monitorsRepository.updateById as jest.Mock).mockResolvedValue(makeMonitor());
			const { service } = createService({ monitorsRepository });

			await service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: { name: "x", heartbeatSlug: "backup" } });

			expect(monitorsRepository.updateById).toHaveBeenCalledWith(
				MONITOR_ID,
				TEAM_ID,
				{ name: "x" },
				{ unsetProxyId: false, unsetDockerTls: false, unsetSecret: false }
			);
		});

		it("doesn't load the stored monitor when no slug is sent", async () => {
			const monitorsRepository = createMonitorsRepositoryMock();
			(monitorsRepository.updateById as jest.Mock).mockResolvedValue(makeMonitor());
			const { service } = createService({ monitorsRepository });

			await service.editMonitor({ teamId: TEAM_ID, monitorId: MONITOR_ID, body: { name: "x" } });

			expect(monitorsRepository.findById).not.toHaveBeenCalled();
		});
	});
});
