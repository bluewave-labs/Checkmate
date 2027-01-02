import { type Monitor, type MonitorEdit } from "@/domain/monitors/monitor.type.js";
import type {
	MonitorType,
	MonitorsWithChecksByTeamIdResult,
	DashboardByTeamIdResult,
	MonitorStatusSummary,
	UptimeDetailsResult,
	UptimeDetailsSupportedType,
	HardwareMetricsResult,
	PageSpeedDetailsResult,
	GamesMap,
	GroupedGeoCheckResult,
	DockerDetailsResult,
	DockerContainerDetailsResult,
	DockerContainerLogsResult,
	MonitorGroupSummary,
} from "@/domain/monitors/monitor.type.js";
import { supportsGeoCheck, supportsUptimeDetails } from "@/domain/monitors/monitor.type.js";
import type { UptimeChecksResult, PageSpeedChecksResult, DockerChecksResult, DockerContainerStatsBucket } from "@/domain/checks/check.type.js";
import type { GeoContinent } from "@/domain/geo-checks/geo-check.type.js";
import type { ICheckRollupsRepository } from "@/domain/check-rollups/check-rollup.repository.interface.js";
import type { IChecksRepository } from "@/domain/checks/check.repository.interface.js";
import type { IGeoChecksRepository } from "@/domain/geo-checks/geo-check.repository.interface.js";
import type { IIncidentsRepository } from "@/domain/incidents/incident.repository.interface.js";
import type { IMaintenanceWindowsRepository } from "@/domain/maintenance-windows/maintenance-window.repository.interface.js";
import type { IMonitorStatsRepository } from "@/domain/monitor-stats/monitor-stats.repository.interface.js";
import type { IMonitorsRepository } from "@/domain/monitors/monitor.repository.interface.js";
import type { IStatusPagesRepository } from "@/domain/status-pages/status-page-repository.interface.js";
import type { IGroupsRepository } from "@/domain/groups/group.repository.interface.js";
import demoMonitorsData from "@/utils/demoMonitors.json" with { type: "json" };
import { AppError, internalError } from "@/utils/AppError.js";
import type { ImportedMonitor } from "@/api/validation/monitorValidation.js";
import { ILogger } from "@/utils/logger/logger.js";
import { IJobScheduler } from "@/worker/worker.interface.js";
import { DateRange, type SortOrder } from "@/types/query.js";
import { IDockerLogsRepository } from "@/domain/docker/docker-log.repository.interface.js";
import { IEncryptionService } from "@/service/encryption/encryptionService.js";
import { isCaptureDockerUrl, isDockerTlsUrl, usesDockerTls } from "@/utils/dockerHost.js";
import { toHeartbeatSlug } from "@/utils/heartbeatSlug.js";
import { usesRollups } from "@/utils/dataUtils.js";
import { monitorErrors } from "@/domain/monitors/monitor.errors.js";
import { toSecretAction, type SecretAction } from "@/utils/secretField.js";

const SERVICE_NAME = "MonitorService";

const isUptimeChecksResult = (result: UptimeChecksResult | PageSpeedChecksResult | DockerChecksResult): result is UptimeChecksResult =>
	supportsUptimeDetails(result.monitorType);

// Docker's RestartCount is cumulative and resets to 0 when a container is recreated, so restarts in the
// date range are recovered from bucket min/max deltas; a drop between buckets means a recreate.
const computeRestartsInRange = (aggregate: DockerContainerStatsBucket[]): number => {
	let restarts = 0;
	let prevMax: number | null = null;
	for (const bucket of aggregate) {
		const { minRestartCount: min, maxRestartCount: max } = bucket;
		if (min === null || max === null) continue;
		restarts += Math.max(0, max - min);
		if (prevMax !== null) {
			const delta = min - prevMax;
			restarts += delta >= 0 ? delta : min + 1;
		}
		prevMax = max;
	}
	return restarts;
};

export interface IMonitorService {
	// create
	createMonitor(teamId: string, userId: string, body: Partial<Monitor>): Promise<Monitor>;
	createMonitors(monitors: Array<Monitor>): Promise<Monitor[] | null>;
	addDemoMonitors(args: { userId: string; teamId: string }): Promise<Monitor[]>;

	// read
	getUptimeDetailsById(args: { teamId: string; monitorId: string; dateRange: DateRange }): Promise<UptimeDetailsResult>;
	getHardwareMetricsById(args: { teamId: string; monitorId: string; dateRange: DateRange }): Promise<HardwareMetricsResult>;
	getPageSpeedDetailsById(args: { teamId: string; monitorId: string; dateRange: DateRange }): Promise<PageSpeedDetailsResult>;
	getDockerDetailsById(args: { teamId: string; monitorId: string; dateRange: DateRange }): Promise<DockerDetailsResult>;
	getDockerContainerByName(args: {
		teamId: string;
		monitorId: string;
		containerName: string;
		dateRange: DateRange;
	}): Promise<DockerContainerDetailsResult>;
	getDockerContainerLogs(args: {
		teamId: string;
		monitorId: string;
		containerName: string;
		before?: Date;
		after?: Date;
		limit: number;
	}): Promise<DockerContainerLogsResult>;
	getGeoChecksByMonitorId(args: {
		teamId: string;
		monitorId: string;
		dateRange: DateRange;
		continents?: GeoContinent[];
	}): Promise<GroupedGeoCheckResult>;
	getMonitorById(args: { teamId: string; monitorId: string }): Promise<Monitor>;
	getMonitorsByTeamId(args: {
		teamId: string;
		limit?: number;
		type?: MonitorType | MonitorType[];
		tags?: string | string[];
		group?: string;
		page?: number;
		rowsPerPage?: number;
		filter?: string;
		field?: string;
		order?: "asc" | "desc";
	}): Promise<Monitor[] | null>;
	getMonitorsWithChecksByTeamId(args: {
		teamId: string;
		limit?: number;
		type?: MonitorType | MonitorType[];
		tags?: string | string[];
		group?: string;
		page?: number;
		rowsPerPage?: number;
		filter?: string;
		field?: string;
		order?: "asc" | "desc";
	}): Promise<MonitorsWithChecksByTeamIdResult>;
	getDashboardByTeamId(args: { teamId: string; limit?: number; order?: SortOrder }): Promise<DashboardByTeamIdResult>;
	getStatusSummariesByTeamId(args: { teamId: string }): Promise<MonitorStatusSummary[]>;
	getMonitorGroupsByTeamId(args: {
		teamId: string;
		type?: MonitorType | MonitorType[];
		tags?: string | string[];
		filter?: string;
		field?: string;
	}): Promise<MonitorGroupSummary[]>;
	getAllGames(): GamesMap;

	// update
	editMonitor(args: { teamId: string; monitorId: string; body: MonitorEdit }): Promise<Monitor>;
	pauseMonitor(args: { teamId: string; monitorId: string }): Promise<Monitor>;
	bulkPauseMonitors(args: { teamId: string; monitorIds: string[]; pause: boolean }): Promise<{ monitors: Monitor[]; failedCount: number }>;

	// delete
	deleteMonitor(args: { teamId: string; monitorId: string }): Promise<Monitor>;
	bulkDeleteMonitors(args: { teamId: string; monitorIds: string[] }): Promise<{ deletedCount: number; failedCount: number }>;
	deleteAllMonitors(args: { teamId: string }): Promise<number>;

	// notifications
	updateNotifications(args: { teamId: string; monitorIds: string[]; notificationIds: string[]; action: "add" | "remove" | "set" }): Promise<number>;

	// other
	exportMonitorsToJSON(args: { teamId: string }): Promise<Monitor[]>;
	importMonitorsFromJSON(args: { teamId: string; userId: string; monitors: ImportedMonitor[] }): Promise<{ imported: number; errors: string[] }>;
}

export class MonitorService implements IMonitorService {
	static SERVICE_NAME = SERVICE_NAME;

	private scheduler: IJobScheduler;
	private logger: ILogger;
	private games: GamesMap;
	private monitorsRepository: IMonitorsRepository;
	private checksRepository: IChecksRepository;
	private checkRollupsRepository: ICheckRollupsRepository;
	private geoChecksRepository: IGeoChecksRepository;
	private dockerLogsRepository: IDockerLogsRepository;
	private monitorStatsRepository: IMonitorStatsRepository;
	private statusPagesRepository: IStatusPagesRepository;
	private groupsRepository: IGroupsRepository;
	private incidentsRepository: IIncidentsRepository;
	private maintenanceWindowsRepository: IMaintenanceWindowsRepository;
	private encryptionService: IEncryptionService;

	constructor({
		scheduler,
		logger,
		games,
		monitorsRepository,
		checksRepository,
		checkRollupsRepository,
		geoChecksRepository,
		dockerLogsRepository,
		monitorStatsRepository,
		statusPagesRepository,
		incidentsRepository,
		maintenanceWindowsRepository,
		groupsRepository,
		encryptionService,
	}: {
		scheduler: IJobScheduler;
		logger: ILogger;
		games: GamesMap;
		monitorsRepository: IMonitorsRepository;
		checksRepository: IChecksRepository;
		checkRollupsRepository: ICheckRollupsRepository;
		geoChecksRepository: IGeoChecksRepository;
		dockerLogsRepository: IDockerLogsRepository;
		monitorStatsRepository: IMonitorStatsRepository;
		statusPagesRepository: IStatusPagesRepository;
		incidentsRepository: IIncidentsRepository;
		maintenanceWindowsRepository: IMaintenanceWindowsRepository;
		groupsRepository: IGroupsRepository;
		encryptionService: IEncryptionService;
	}) {
		this.scheduler = scheduler;
		this.logger = logger.child({ service: SERVICE_NAME });
		this.games = games;
		this.monitorsRepository = monitorsRepository;
		this.checksRepository = checksRepository;
		this.checkRollupsRepository = checkRollupsRepository;
		this.geoChecksRepository = geoChecksRepository;
		this.dockerLogsRepository = dockerLogsRepository;
		this.monitorStatsRepository = monitorStatsRepository;
		this.statusPagesRepository = statusPagesRepository;
		this.incidentsRepository = incidentsRepository;
		this.maintenanceWindowsRepository = maintenanceWindowsRepository;
		this.groupsRepository = groupsRepository;
		this.encryptionService = encryptionService;
	}

	private applyHeartbeatDefaults = (body: Partial<Monitor>) => {
		if (body.type !== "heartbeat") {
			delete body.heartbeatSlug; // Not needed for non-heartbeat
			return;
		}
		body.url = "";
		body.geoCheckEnabled = false;
		body.proxyMode = "none";
	};

	private assertGroupOnTeam = async (groupId: string | null | undefined, teamId: string) => {
		if (!groupId) return;
		await this.groupsRepository.findById(groupId, teamId);
	};

	createMonitor = async (teamId: string, userId: string, body: Monitor): Promise<Monitor> => {
		await this.assertGroupOnTeam(body.groupId, teamId);
		this.applyHeartbeatDefaults(body); // Set defaults for heartbeat monitors, does nothing otherwise
		// proxyId is only needed in custom mode
		if (body.proxyMode !== "custom") {
			delete body.proxyId;
		}

		// Encrypt docker TLS keys
		this.encryptDockerTls(body, "create");
		if (body.type === "docker" && isCaptureDockerUrl(body.url)) {
			body.dockerLogsEnabled = false;
		}

		this.flagSecret(body);
		this.flagHeaders(body);

		const monitor = await this.monitorsRepository.create(body, teamId, userId);
		if (!monitor) {
			throw new AppError(internalError, { message: "Failed to create monitor", service: SERVICE_NAME });
		}

		this.scheduler.addJob(monitor.id, monitor);
		return monitor;
	};

	createMonitors = async (monitors: Array<Monitor>): Promise<Monitor[] | null> => {
		monitors.forEach((monitor) => {
			this.applyHeartbeatDefaults(monitor);
			this.flagSecret(monitor);
			this.flagHeaders(monitor);
			this.encryptDockerTls(monitor, "create");
		});

		const createdMonitors = await this.monitorsRepository.createMonitors(monitors);
		if (!createdMonitors || createdMonitors.length === 0) {
			throw new AppError(internalError, { message: "Failed to create monitors", service: SERVICE_NAME });
		}

		await Promise.all(createdMonitors.map((monitor) => this.scheduler.addJob(monitor.id, monitor)));
		return createdMonitors;
	};

	addDemoMonitors = async ({ userId, teamId }: { userId: string; teamId: string }): Promise<Monitor[]> => {
		const monitors = demoMonitorsData.map((monitor) => ({
			userId,
			teamId,
			name: monitor.name,
			description: monitor.name,
			type: "http" as const,
			url: monitor.url,
			interval: 60000,
		}));
		const demoMonitors = await this.monitorsRepository.createMonitors(monitors as unknown as Monitor[]);

		await Promise.all(demoMonitors.map((monitor) => this.scheduler.addJob(monitor.id, monitor)));
		return demoMonitors;
	};

	private findUptimeChecks = async (monitorId: string, type: UptimeDetailsSupportedType, dateRange: DateRange) => {
		if (usesRollups(dateRange)) {
			return this.checkRollupsRepository.findUptimeDateRange(monitorId, type, dateRange);
		}
		return this.checksRepository.findByDateRangeAndMonitorId(monitorId, dateRange, { type });
	};

	getUptimeDetailsById = async ({
		teamId,
		monitorId,
		dateRange,
	}: {
		teamId: string;
		monitorId: string;
		dateRange: DateRange;
	}): Promise<UptimeDetailsResult> => {
		const monitor = await this.monitorsRepository.findById(monitorId, teamId);
		if (!monitor) {
			throw new AppError(monitorErrors.notFound, {
				message: `Monitor with ID ${monitorId} not found.`,
				service: SERVICE_NAME,
			});
		}

		if (!supportsUptimeDetails(monitor.type)) {
			throw new AppError(monitorErrors.notUptimeMonitor, {
				message: `${monitor.type} monitors are not supported for uptime details`,
				service: SERVICE_NAME,
			});
		}

		const checksData = await this.findUptimeChecks(monitor.id, monitor.type, dateRange);
		const monitorStats = await this.monitorStatsRepository.findByMonitorId(monitor.id);

		if (!isUptimeChecksResult(checksData)) {
			throw new AppError(monitorErrors.notUptimeMonitor, {
				message: `${monitor.type} monitors are not supported for uptime details`,
				service: SERVICE_NAME,
			});
		}

		return {
			monitorData: {
				monitor,
				groupedChecks: checksData.groupedChecks,
				groupedUpChecks: checksData.groupedUpChecks,
				groupedDownChecks: checksData.groupedDownChecks,
				groupedAvgResponseTime: checksData.avgResponseTime,
				groupedUptimePercentage: checksData.uptimePercentage,
			},
			monitorStats,
		};
	};

	private findHardwareMetrics = async (monitorId: string, dateRange: DateRange, intervalMs: number) => {
		if (usesRollups(dateRange)) {
			return this.checkRollupsRepository.findHardwareMetrics(monitorId, dateRange, intervalMs);
		}
		return this.checksRepository.findHardwareMetrics(monitorId, dateRange, intervalMs);
	};

	getHardwareMetricsById = async ({
		teamId,
		monitorId,
		dateRange,
	}: {
		teamId: string;
		monitorId: string;
		dateRange: DateRange;
	}): Promise<HardwareMetricsResult> => {
		const monitor = await this.monitorsRepository.findById(monitorId, teamId);
		if (!monitor) {
			throw new AppError(monitorErrors.notFound, {
				message: `Monitor with ID ${monitorId} not found.`,
				service: SERVICE_NAME,
			});
		}
		if (monitor.type !== "hardware") {
			throw new AppError(monitorErrors.notHardwareMonitor, {
				message: `${monitor.type} monitors are not supported for hardware metrics`,
				service: SERVICE_NAME,
			});
		}

		const [metrics, monitorStats] = await Promise.all([
			this.findHardwareMetrics(monitor.id, dateRange, monitor.interval),
			this.monitorStatsRepository.findByMonitorId(monitor.id),
		]);

		return { ...metrics, monitor, monitorStats };
	};

	private findPageSpeedChecks = async (monitorId: string, dateRange: DateRange) => {
		if (usesRollups(dateRange)) {
			return this.checkRollupsRepository.findPageSpeedDateRange(monitorId, dateRange);
		}
		return this.checksRepository.findByDateRangeAndMonitorId(monitorId, dateRange, { type: "pagespeed" });
	};

	getPageSpeedDetailsById = async ({
		teamId,
		monitorId,
		dateRange,
	}: {
		teamId: string;
		monitorId: string;
		dateRange: DateRange;
	}): Promise<PageSpeedDetailsResult> => {
		const monitor = await this.monitorsRepository.findById(monitorId, teamId);
		if (!monitor) {
			throw new AppError(monitorErrors.notFound, {
				message: `Monitor with ID ${monitorId} not found.`,
				service: SERVICE_NAME,
			});
		}
		if (monitor.type !== "pagespeed") {
			throw new AppError(monitorErrors.notPageSpeedMonitor, {
				message: `${monitor.type} monitors are not supported for pagespeed details`,
				service: SERVICE_NAME,
			});
		}

		const checksData = await this.findPageSpeedChecks(monitor.id, dateRange);

		if (checksData.monitorType !== "pagespeed") {
			throw new AppError(internalError, {
				message: "Unable to load pagespeed stats for this monitor",
				service: SERVICE_NAME,
			});
		}

		const monitorStats = await this.monitorStatsRepository.findByMonitorId(monitor.id);

		return {
			monitorData: {
				monitor,
				groupedChecks: checksData.groupedChecks,
			},
			monitorStats,
		};
	};

	private findDockerChecks = async (monitorId: string, dateRange: DateRange) => {
		if (usesRollups(dateRange)) {
			return this.checkRollupsRepository.findDockerDateRange(monitorId, dateRange);
		}
		return this.checksRepository.findByDateRangeAndMonitorId(monitorId, dateRange, { type: "docker" });
	};

	private findDockerContainerChecks = async (monitorId: string, containerName: string, dateRange: DateRange) => {
		if (usesRollups(dateRange)) {
			return this.checkRollupsRepository.findDockerContainerChecks(monitorId, containerName, dateRange);
		}
		return this.checksRepository.findDockerContainerChecks(monitorId, containerName, dateRange);
	};

	getDockerDetailsById = async ({
		teamId,
		monitorId,
		dateRange,
	}: {
		teamId: string;
		monitorId: string;
		dateRange: DateRange;
	}): Promise<DockerDetailsResult> => {
		const monitor = await this.monitorsRepository.findById(monitorId, teamId);
		if (!monitor) {
			throw new AppError(monitorErrors.notFound, {
				message: `Monitor with ID ${monitorId} not found.`,
				service: SERVICE_NAME,
			});
		}
		if (monitor.type !== "docker") {
			throw new AppError(monitorErrors.notDockerMonitor, {
				message: `${monitor.type} monitors are not supported for docker details`,
				service: SERVICE_NAME,
			});
		}

		const checksData = await this.findDockerChecks(monitor.id, dateRange);

		if (checksData.monitorType !== "docker") {
			throw new AppError(internalError, {
				message: "Unable to load docker stats for this monitor",
				service: SERVICE_NAME,
			});
		}

		const monitorStats = await this.monitorStatsRepository.findByMonitorId(monitor.id);

		return {
			monitor,
			stats: {
				aggregateData: checksData.aggregateData,
				upChecks: checksData.upChecks,
				aggregate: checksData.aggregate,
				latest: checksData.latest,
			},
			monitorStats,
		};
	};

	getDockerContainerByName = async ({
		teamId,
		monitorId,
		containerName,
		dateRange,
	}: {
		teamId: string;
		monitorId: string;
		containerName: string;
		dateRange: DateRange;
	}): Promise<DockerContainerDetailsResult> => {
		const monitor = await this.monitorsRepository.findById(monitorId, teamId);
		if (!monitor) {
			throw new AppError(monitorErrors.notFound, {
				message: `Monitor with ID ${monitorId} not found.`,
				service: SERVICE_NAME,
			});
		}
		if (monitor.type !== "docker") {
			throw new AppError(monitorErrors.notDockerMonitor, {
				message: `${monitor.type} monitors are not supported for docker container details`,
				service: SERVICE_NAME,
			});
		}

		const { aggregate, latest } = await this.findDockerContainerChecks(monitor.id, containerName, dateRange);

		return {
			monitor,
			stats: {
				aggregate,
				latest,
				restartsInRange: computeRestartsInRange(aggregate),
			},
		};
	};

	getDockerContainerLogs = async ({
		teamId,
		monitorId,
		containerName,
		before,
		after,
		limit,
	}: {
		teamId: string;
		monitorId: string;
		containerName: string;
		before?: Date;
		after?: Date;
		limit: number;
	}): Promise<DockerContainerLogsResult> => {
		const monitor = await this.monitorsRepository.findById(monitorId, teamId);
		if (!monitor) {
			throw new AppError(monitorErrors.notFound, {
				message: `Monitor with ID ${monitorId} not found`,
				service: SERVICE_NAME,
			});
		}

		if (monitor.type !== "docker") {
			throw new AppError(monitorErrors.notDockerMonitor, {
				message: `${monitor.type} monitors are not supported for docker container logs`,
				service: SERVICE_NAME,
			});
		}

		const logs = await this.dockerLogsRepository.findByContainerName({ monitorId, containerName, before, after, limit });
		const nextCursor = !after && logs.length === limit ? (logs[logs.length - 1]?.checkedAt ?? null) : null;
		return { logs, nextCursor };
	};

	private findGroupedGeoChecks = async (monitorId: string, dateRange: DateRange, continents?: GeoContinent[]) => {
		if (usesRollups(dateRange)) {
			return this.checkRollupsRepository.findGeoDateRange(monitorId, dateRange, continents);
		}
		return this.geoChecksRepository.findGroupedByMonitorIdAndDateRange(monitorId, dateRange, continents);
	};

	getGeoChecksByMonitorId = async ({
		teamId,
		monitorId,
		dateRange,
		continents,
	}: {
		teamId: string;
		monitorId: string;
		dateRange: DateRange;
		continents?: GeoContinent[];
	}): Promise<GroupedGeoCheckResult> => {
		const monitor = await this.monitorsRepository.findById(monitorId, teamId);
		if (!monitor) {
			throw new AppError(monitorErrors.notFound, {
				message: `Monitor with ID ${monitorId} not found.`,
				service: SERVICE_NAME,
			});
		}

		if (!supportsGeoCheck(monitor.type) || !monitor.geoCheckEnabled) {
			return { groupedGeoChecks: [] };
		}

		const groupedGeoChecks = await this.findGroupedGeoChecks(monitor.id, dateRange, continents);
		return { groupedGeoChecks };
	};

	getMonitorById = async ({ teamId, monitorId }: { teamId: string; monitorId: string }): Promise<Monitor> => {
		return await this.monitorsRepository.findById(monitorId, teamId);
	};

	getMonitorsByTeamId = async ({
		teamId,
		type,
		tags,
		filter,
		group,
	}: {
		teamId: string;
		type?: MonitorType | MonitorType[];
		tags?: string | string[];
		filter?: string;
		group?: string;
	}): Promise<Monitor[]> => {
		return await this.monitorsRepository.findByTeamId(teamId, { type, tags, filter, group });
	};

	getMonitorsWithChecksByTeamId = async ({
		teamId,
		limit,
		type,
		tags,
		group,
		page,
		rowsPerPage,
		filter,
		field,
		order,
	}: {
		teamId: string;
		limit?: number;
		type?: MonitorType | MonitorType[];
		tags?: string | string[];
		group?: string;
		page?: number;
		rowsPerPage?: number;
		filter?: string;
		field?: string;
		order?: "asc" | "desc";
	}): Promise<MonitorsWithChecksByTeamIdResult> => {
		const summary = await this.monitorsRepository.findMonitorsSummaryByTeamId(teamId, { type, tags, group });
		const count = await this.monitorsRepository.findMonitorCountByTeamIdAndType(teamId, { type, tags, group, filter, field });
		const monitors = await this.monitorsRepository.findByTeamIdWithStats(teamId, {
			limit,
			type,
			tags,
			group,
			page,
			rowsPerPage,
			filter,
			field,
			order,
		});

		const snapshotTypes: MonitorType[] = ["hardware"];
		const requestedTypes = Array.isArray(type) ? type : type ? [type] : [];
		const snapshotOnlyRequest =
			requestedTypes.length > 0 && requestedTypes.every((requestedType) => snapshotTypes.includes(requestedType as MonitorType));

		const monitorsWithChecks = monitors.map((monitor: Monitor) => {
			const rawChecks = monitor.recentChecks ?? [];
			const isSnapshotType = snapshotOnlyRequest || snapshotTypes.includes(monitor.type);
			const checks = isSnapshotType ? rawChecks.slice(-1) : rawChecks;
			monitor.recentChecks = checks;
			return monitor;
		});
		return { summary: summary ?? null, count, monitors: monitorsWithChecks };
	};

	getDashboardByTeamId = async ({
		teamId,
		limit,
		order,
	}: {
		teamId: string;
		limit?: number;
		order?: SortOrder;
	}): Promise<DashboardByTeamIdResult> => {
		return await this.monitorsRepository.findDashboardByTeamId(teamId, { limit, order });
	};

	getStatusSummariesByTeamId = async ({ teamId }: { teamId: string }): Promise<MonitorStatusSummary[]> => {
		return await this.monitorsRepository.findStatusSummariesByTeamId(teamId);
	};

	getMonitorGroupsByTeamId = async ({
		teamId,
		type,
		tags,
		filter,
		field,
	}: {
		teamId: string;
		type?: MonitorType | MonitorType[];
		tags?: string | string[];
		filter?: string;
		field?: string;
	}): Promise<MonitorGroupSummary[]> => {
		return await this.monitorsRepository.findGroupSummariesByTeamId(teamId, { type, tags, filter, field });
	};

	getAllGames = (): GamesMap => {
		return this.games;
	};

	editMonitor = async ({ teamId, monitorId, body }: { teamId: string; monitorId: string; body: MonitorEdit }) => {
		await this.assertGroupOnTeam(body.groupId, teamId);
		if (body.heartbeatSlug !== undefined) {
			const stored = await this.monitorsRepository.findById(monitorId, teamId);
			if (stored.type !== "heartbeat") delete body.heartbeatSlug;
		}
		// Moving off custom mode orphans the stored proxyId. Unset it so the stale reference doesn't block deleting that proxy
		const unsetProxyId = body.proxyMode !== undefined && body.proxyMode !== "custom";
		if (unsetProxyId) {
			delete body.proxyId;
		}

		// Handle Docker TLS
		const unsetDockerTls = body.url !== undefined && !usesDockerTls(body.url, body.dockerTlsEnabled);
		this.encryptDockerTls(body, "edit");
		if (body.type === "docker" && usesDockerTls(body.url, body.dockerTlsEnabled)) body.dockerTlsEnabled = true;
		if (body.type === "docker" && isDockerTlsUrl(body.url) && body.dockerTlsKey === undefined) {
			const stored = await this.monitorsRepository.findById(monitorId, teamId);
			if (usesDockerTls(body.url, body.dockerTlsEnabled) && !stored.dockerTlsKeySet) {
				throw new AppError(monitorErrors.dockerTlsKeyRequired, {
					service: SERVICE_NAME,
				});
			}
		}
		await this.normalizeCaptureDocker(body, monitorId, teamId);
		const unsetSecret = this.applySecretEdit(body);
		await this.rejectHeadersOnNonHttp(body, monitorId, teamId);
		await this.keepStoredHeaderValues(body, monitorId, teamId);
		this.flagHeaders(body);
		delete body.type; // Monitor types are fixed at creation
		const editedMonitor = await this.monitorsRepository.updateById(monitorId, teamId, body, { unsetProxyId, unsetDockerTls, unsetSecret });
		await this.scheduler.updateJob(editedMonitor);
		return editedMonitor;
	};

	updateNotifications = async ({
		teamId,
		monitorIds,
		notificationIds,
		action,
	}: {
		teamId: string;
		monitorIds: string[];
		notificationIds: string[];
		action: "add" | "remove" | "set";
	}): Promise<number> => {
		const modifiedCount = await this.monitorsRepository.updateNotifications(teamId, monitorIds, notificationIds, action);

		// If notifications were updated, we should update the jobs in the queue
		if (modifiedCount > 0) {
			const monitors = await this.monitorsRepository.findByIds(monitorIds);
			await Promise.all(monitors.map((monitor) => this.scheduler.updateJob(monitor)));
		}

		return modifiedCount;
	};

	pauseMonitor = async ({ teamId, monitorId }: { teamId: string; monitorId: string }): Promise<Monitor> => {
		const monitor = await this.monitorsRepository.togglePauseById(monitorId, teamId);
		if (monitor.isActive) {
			await this.scheduler.resumeJob(monitor);
		} else {
			await this.scheduler.pauseJob(monitor);
		}
		return monitor;
	};

	bulkPauseMonitors = async ({
		teamId,
		monitorIds,
		pause,
	}: {
		teamId: string;
		monitorIds: string[];
		pause: boolean;
	}): Promise<{ monitors: Monitor[]; failedCount: number }> => {
		const monitors = await this.monitorsRepository.bulkTogglePause(monitorIds, teamId, pause);

		const results = await Promise.allSettled(
			monitors.map(async (monitor) => {
				if (monitor.isActive) {
					await this.scheduler.resumeJob(monitor);
				} else {
					await this.scheduler.pauseJob(monitor);
				}
			})
		);

		let failedCount = 0;
		results.forEach((result, index) => {
			if (result.status === "rejected") {
				failedCount++;
				this.logger.error(
					{ err: result.reason, monitorId: monitors[index]?.id || "unknown", action: pause ? "pause" : "resume" },
					"Failed to sync job queue for monitor during bulk pause/resume"
				);
			}
		});

		return { monitors, failedCount };
	};

	private deleteMonitorChildren = async (monitor: Monitor, teamId: string) => {
		await this.checksRepository.deleteByMonitorId(monitor.id).catch((err: unknown) => {
			this.logger.warn({ err, monitorId: monitor.id, monitorName: monitor.name }, "Error deleting checks for monitor");
		});
		await this.checkRollupsRepository.deleteByMonitorId(monitor.id).catch((err: unknown) => {
			this.logger.warn({ err, monitorId: monitor.id, monitorName: monitor.name }, "Error deleting check rollups for monitor");
		});
		await this.statusPagesRepository.removeMonitorFromStatusPages(monitor.id).catch((err: unknown) => {
			this.logger.warn({ err, monitorId: monitor.id, monitorName: monitor.name }, "Error removing monitor from status pages");
		});

		await this.incidentsRepository.deleteByMonitorId(monitor.id, teamId).catch((err: unknown) => {
			this.logger.warn({ err, monitorId: monitor.id, monitorName: monitor.name }, "Error deleting incidents for monitor");
		});

		await this.maintenanceWindowsRepository.removeMonitorFromMaintenanceWindows(monitor.id, teamId).catch((err: unknown) => {
			this.logger.warn({ err, monitorId: monitor.id, monitorName: monitor.name }, "Error removing monitor from maintenance windows");
		});

		await this.geoChecksRepository.deleteByMonitorId(monitor.id).catch((err: unknown) => {
			this.logger.warn({ err, monitorId: monitor.id, monitorName: monitor.name }, "Error deleting geo checks for monitor");
		});

		await this.dockerLogsRepository.deleteByMonitorId(monitor.id).catch((err: unknown) => {
			this.logger.warn({ err, monitorId: monitor.id, monitorName: monitor.name }, "Error deleting docker logs for monitor");
		});

		await this.monitorStatsRepository.deleteByMonitorId(monitor.id).catch((err: unknown) => {
			this.logger.warn({ err, monitorId: monitor.id, monitorName: monitor.name }, "Error deleting monitor stats for monitor");
		});
	};

	deleteMonitor = async ({ teamId, monitorId }: { teamId: string; monitorId: string }): Promise<Monitor> => {
		const monitor = await this.monitorsRepository.deleteById(monitorId, teamId);

		await this.deleteMonitorChildren(monitor, teamId);
		await this.scheduler.deleteJob(monitor);
		return monitor;
	};

	bulkDeleteMonitors = async ({
		teamId,
		monitorIds,
	}: {
		teamId: string;
		monitorIds: string[];
	}): Promise<{ deletedCount: number; failedCount: number }> => {
		const monitors = await this.monitorsRepository.deleteByIds(monitorIds, teamId);

		const results = await Promise.allSettled(
			monitors.map(async (monitor) => {
				await this.deleteMonitorChildren(monitor, teamId);
				await this.scheduler.deleteJob(monitor);
			})
		);

		let failedCount = 0;
		results.forEach((result, index) => {
			if (result.status === "rejected") {
				failedCount++;
				this.logger.error(
					{ err: result.reason, monitorId: monitors[index]?.id || "unknown" },
					"Failed to clean up job or associated records for monitor during bulk delete"
				);
			}
		});

		return { deletedCount: monitors.length, failedCount };
	};

	deleteAllMonitors = async ({ teamId }: { teamId: string }): Promise<number> => {
		const { monitors, deletedCount } = await this.monitorsRepository.deleteByTeamId(teamId);
		await Promise.all(
			monitors.map(async (monitor) => {
				try {
					await this.deleteMonitorChildren(monitor, teamId);
					await this.scheduler.deleteJob(monitor);
				} catch (error: unknown) {
					this.logger.warn({ err: error, monitorId: monitor.id, monitorName: monitor.name }, "Error deleting associated records for monitor");
				}
			})
		);
		return deletedCount;
	};

	exportMonitorsToJSON = async ({ teamId }: { teamId: string }): Promise<Monitor[]> => {
		const monitors = await this.monitorsRepository.findByTeamId(teamId, {}, { includeRecentChecks: false });

		if (monitors.length === 0) {
			throw new AppError(monitorErrors.nothingToExport, {
				service: SERVICE_NAME,
			});
		}

		const secrets = await this.monitorsRepository.findSecretsByTeamId(teamId);
		const secretById = new Map(secrets.map(({ id, secret }) => [id, secret]));
		const headerSets = await this.monitorsRepository.findHeadersByTeamId(teamId);
		const headersById = new Map(headerSets.map(({ id, headers }) => [id, headers]));
		const tlsKeys = await this.monitorsRepository.findDockerTlsKeysByTeamId(teamId);
		if (tlsKeys.length > 0 && !this.encryptionService.isConfigured()) {
			throw new AppError(monitorErrors.encryptionKeyMissing, {
				message: "Exporting Docker TLS keys requires ENCRYPTION_KEY to be set on the server",
				service: SERVICE_NAME,
			});
		}
		const tlsKeyById = new Map(tlsKeys.map(({ id, dockerTlsKey }) => [id, this.encryptionService.decrypt(dockerTlsKey)]));
		return monitors.map((monitor) => ({
			...monitor,
			secret: secretById.get(monitor.id),
			headers: headersById.get(monitor.id),
			dockerTlsKey: tlsKeyById.get(monitor.id),
		}));
	};

	importMonitorsFromJSON = async ({
		teamId,
		userId,
		monitors,
	}: {
		teamId: string;
		userId: string;
		monitors: ImportedMonitor[];
	}): Promise<{ imported: number; errors: string[] }> => {
		const errors: string[] = [];

		const cleanedMonitors: Monitor[] = monitors.map((monitor) => ({
			...monitor,
			id: "",
			teamId,
			userId,
			groupId: null,
			recentChecks: [],
			createdAt: "",
			updatedAt: "",
			lastEvaluatedAt: 0,
		}));

		// Reject duplicate slugs up front
		const heartbeats = cleanedMonitors.filter((monitor) => monitor.type === "heartbeat");
		for (const monitor of heartbeats) {
			if (!monitor.heartbeatSlug) {
				monitor.heartbeatSlug = toHeartbeatSlug(monitor.name);
			}
		}

		const slugs = heartbeats.map((monitor) => monitor.heartbeatSlug as string);
		const duplicateInFile = slugs.find((slug, index) => slugs.indexOf(slug) !== index);
		if (duplicateInFile) {
			throw new AppError(monitorErrors.heartbeatSlugTaken, {
				message: `Slug "${duplicateInFile}" appears more than once in the import`,
				service: SERVICE_NAME,
			});
		}

		const existing = await this.monitorsRepository.findExistingHeartbeatSlugs(teamId, slugs);
		if (existing.length) {
			throw new AppError(monitorErrors.heartbeatSlugTaken, {
				message: `Slugs already in use: ${existing.join(", ")}`,
				service: SERVICE_NAME,
			});
		}

		const createdMonitors = await this.createMonitors(cleanedMonitors);

		return { imported: createdMonitors!.length, errors };
	};

	private willHaveSecret = (action: SecretAction, isStored: boolean): boolean => {
		if (action === "replace") return true;
		if (action === "clear") return false;
		return isStored;
	};

	// Capture-backed Docker monitors authenticate with the API secret and never collect logs; socket and TLS hosts have no secret.
	private normalizeCaptureDocker = async (body: MonitorEdit, monitorId: string, teamId: string) => {
		if (body.type !== "docker") return;

		if (body.url !== undefined && !isCaptureDockerUrl(body.url)) {
			delete body.secret;
			body.clearSecret = true;
			return;
		}

		const action = toSecretAction(body.secret, body.clearSecret);
		if (body.url === undefined && action === "keep") return;

		const stored = await this.monitorsRepository.findById(monitorId, teamId);
		if (body.url === undefined && !isCaptureDockerUrl(stored.url)) return;

		body.dockerLogsEnabled = false;
		if (!this.willHaveSecret(action, stored.secretSet === true)) {
			throw new AppError(monitorErrors.captureSecretRequired, { service: SERVICE_NAME });
		}
	};

	private encryptDockerTls = (body: Partial<Monitor>, mode: "create" | "edit") => {
		if (body.type !== "docker" && mode === "create") return;

		if (body.url !== undefined && !usesDockerTls(body.url, body.dockerTlsEnabled)) {
			body.dockerTlsCa = undefined;
			body.dockerTlsCert = undefined;
			body.dockerTlsKey = undefined;
			body.dockerTlsKeySet = false;
			return;
		}

		if (!body.dockerTlsKey) {
			delete body.dockerTlsKey; // empty field means keeps stored key
			return;
		}

		if (!this.encryptionService.isConfigured()) {
			throw new AppError(monitorErrors.encryptionKeyMissing, {
				message:
					'Docker TLS credentials require ENCRYPTION_KEY to be set on the server. Generate one with "openssl rand -base64 32", set the same value for both the API and worker, and restart.',
				service: SERVICE_NAME,
			});
		}

		body.dockerTlsKey = this.encryptionService.encrypt(body.dockerTlsKey);
		body.dockerTlsKeySet = true;
	};

	private keepStoredHeaderValues = async (body: Partial<Monitor>, monitorId: string, teamId: string) => {
		if (!body.headers?.some(({ value }) => value === "")) return;
		await this.monitorsRepository.findById(monitorId, teamId);
		const stored = await this.monitorsRepository.findHeadersById(monitorId);
		const storedValue = new Map(stored.map(({ key, value }) => [key.toLowerCase(), value]));
		body.headers = body.headers.map((header) => {
			if (header.value !== "") return header;
			const value = storedValue.get(header.key.toLowerCase());
			if (value === undefined) {
				throw new AppError(monitorErrors.headerValueRequired, { message: `Header "${header.key}" needs a value`, service: SERVICE_NAME });
			}
			return { key: header.key, value };
		});
	};

	private rejectHeadersOnNonHttp = async (body: Partial<Monitor>, monitorId: string, teamId: string) => {
		if (!body.headers?.length) return;
		const stored = await this.monitorsRepository.findById(monitorId, teamId);
		if (stored.type === "http") return;
		throw new AppError(monitorErrors.headersNotSupported, { service: SERVICE_NAME });
	};

	private flagHeaders = (body: Partial<Monitor>) => {
		if (body.headers === undefined) return;
		body.headerKeys = body.headers.map(({ key }) => key);
	};

	private flagSecret = (body: Partial<Monitor>) => {
		if (body.secret === undefined) return;
		body.secretSet = body.secret.trim() !== "";
	};

	private applySecretEdit = (body: MonitorEdit): boolean => {
		const action = toSecretAction(body.secret, body.clearSecret);
		delete body.clearSecret;
		if (action === "replace") {
			body.secretSet = true;
			return false;
		}
		delete body.secret;
		if (action === "keep") return false;
		body.secretSet = false;
		return true;
	};
}
