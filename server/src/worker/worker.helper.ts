const SERVICE_NAME = "JobQueueHelper";
import { ISettingsService } from "@/domain/app-settings/app-settings.service.js";
import { ICheckService } from "@/domain/checks/check.service.js";
import { IChecksRepository } from "@/domain/checks/check.repository.interface.js";
import { IGeoChecksRepository } from "@/domain/geo-checks/geo-check.repository.interface.js";
import { IIncidentsRepository } from "@/domain/incidents/incident.repository.interface.js";
import { IMonitorStatsRepository } from "@/domain/monitor-stats/monitor-stats.repository.interface.js";
import { IMonitorsRepository } from "@/domain/monitors/monitor.repository.interface.js";
import { IJobsRepository } from "@/domain/jobs/job.repository.interface.js";
import { ITeamsRepository } from "@/domain/teams/team.repository.interface.js";
import { ILogger } from "@/utils/logger/logger.js";
import { IDockerLogsRepository } from "@/domain/docker/docker-log.repository.interface.js";
import { ITelemetryService } from "@/domain/telemetry/telemetry.service.js";
import { IConnectHeartbeatService } from "@/domain/connect/connect-heartbeat.service.js";
import { ICheckRollupsRepository } from "@/domain/check-rollups/check-rollup.repository.interface.js";
import { ICheckRollupService } from "@/domain/check-rollups/check-rollup.service.js";
export interface IWorkerHelper {
	getCleanupOrphanedJob(): () => Promise<void>;
	getCleanupRetentionJob(): () => Promise<void>;
	getRollupChecksJob(): () => Promise<void>;
	getTelemetryJob(): () => Promise<void>;
	getConnectHeartbeatJob(): () => Promise<void>;
}

export class WorkerHelper implements IWorkerHelper {
	static SERVICE_NAME = SERVICE_NAME;

	private logger: ILogger;
	private checkService: ICheckService;
	private settingsService: ISettingsService;
	private monitorsRepository: IMonitorsRepository;
	private jobsRepository: IJobsRepository;
	private teamsRepository: ITeamsRepository;
	private monitorStatsRepository: IMonitorStatsRepository;
	private checksRepository: IChecksRepository;
	private incidentsRepository: IIncidentsRepository;
	private geoChecksRepository: IGeoChecksRepository;
	private dockerLogsRepository: IDockerLogsRepository;
	private telemetryService: ITelemetryService;
	private connectHeartbeatService: IConnectHeartbeatService;
	private checkRollupsRepository: ICheckRollupsRepository;
	private checkRollupService: ICheckRollupService;

	constructor(
		logger: ILogger,
		checkService: ICheckService,
		settingsService: ISettingsService,
		monitorsRepository: IMonitorsRepository,
		jobsRepository: IJobsRepository,
		teamsRepository: ITeamsRepository,
		monitorStatsRepository: IMonitorStatsRepository,
		checksRepository: IChecksRepository,
		incidentsRepository: IIncidentsRepository,
		geoChecksRepository: IGeoChecksRepository,
		dockerLogsRepository: IDockerLogsRepository,
		telemetryService: ITelemetryService,
		connectHeartbeatService: IConnectHeartbeatService,
		checkRollupsRepository: ICheckRollupsRepository,
		checkRollupService: ICheckRollupService
	) {
		this.logger = logger.child({ service: SERVICE_NAME });
		this.checkService = checkService;
		this.settingsService = settingsService;
		this.monitorsRepository = monitorsRepository;
		this.jobsRepository = jobsRepository;
		this.teamsRepository = teamsRepository;
		this.monitorStatsRepository = monitorStatsRepository;
		this.checksRepository = checksRepository;
		this.incidentsRepository = incidentsRepository;
		this.geoChecksRepository = geoChecksRepository;
		this.dockerLogsRepository = dockerLogsRepository;
		this.telemetryService = telemetryService;
		this.connectHeartbeatService = connectHeartbeatService;
		this.checkRollupsRepository = checkRollupsRepository;
		this.checkRollupService = checkRollupService;
	}

	getTelemetryJob = () => {
		return async () => {
			await this.telemetryService.handleJob();
		};
	};

	getConnectHeartbeatJob = () => {
		return async () => {
			await this.connectHeartbeatService.handleJob();
		};
	};

	getCleanupOrphanedJob = () => {
		return async () => {
			try {
				this.logger.info("Starting cleanup of orphaned data");

				// Get all valid team IDs
				const validTeamIds = await this.teamsRepository.findAllTeamIds();
				this.logger.debug({ count: validTeamIds.length }, "Found valid teams");

				// Remove orphaned monitors (monitors without a valid team)
				const deletedMonitorCount = await this.monitorsRepository.deleteByTeamIdsNotIn(validTeamIds);
				if (deletedMonitorCount > 0) {
					this.logger.info({ count: deletedMonitorCount }, "Deleted orphaned monitors");
				}

				// Remove orphaned monitorStats (stats without a valid monitor)
				const allMonitorIds = await this.monitorsRepository.findAllMonitorIds();
				this.logger.debug({ count: allMonitorIds.length }, "Found valid monitors");

				const deletedStatsCount = await this.monitorStatsRepository.deleteByMonitorIdsNotIn(allMonitorIds);
				if (deletedStatsCount > 0) {
					this.logger.info({ count: deletedStatsCount }, "Deleted orphaned monitor stats");
				}

				// Remove orphaned checks
				const deletedChecksCount = await this.checksRepository.deleteByMonitorIdsNotIn(allMonitorIds);
				if (deletedChecksCount > 0) {
					this.logger.info({ count: deletedChecksCount }, "Deleted orphaned checks");
				}

				// Remove orphaned rollups
				const deletedRollupsCount = await this.checkRollupsRepository.deleteByMonitorIdsNotIn(allMonitorIds);
				if (deletedRollupsCount > 0) {
					this.logger.info({ count: deletedRollupsCount }, "Deleted orphaned check rollups");
				}

				// Remove orphaned incidents
				const deletedIncidentsCount = await this.incidentsRepository.deleteByMonitorIdsNotIn(allMonitorIds);
				if (deletedIncidentsCount > 0) {
					this.logger.info({ count: deletedIncidentsCount }, "Deleted orphaned incidents");
				}

				// Remove orphaned geo checks
				const deletedGeoChecksCount = await this.geoChecksRepository.deleteByMonitorIdsNotIn(allMonitorIds);
				if (deletedGeoChecksCount > 0) {
					this.logger.info({ count: deletedGeoChecksCount }, "Deleted orphaned geo checks");
				}

				const deletedDockerLogsCount = await this.dockerLogsRepository.deleteByMonitorIdsNotIn(allMonitorIds);
				if (deletedDockerLogsCount > 0) {
					this.logger.info({ count: deletedDockerLogsCount }, "Deleted orphaned docker logs");
				}

				// Remove orphaned jobs
				const deletedJobsCount = await this.jobsRepository.deleteByMonitorIdsNotIn(allMonitorIds);
				if (deletedJobsCount > 0) {
					this.logger.info({ count: deletedJobsCount }, "Deleted orphaned jobs");
				}

				this.logger.info("Cleanup of orphaned data completed");
			} catch (error: unknown) {
				this.logger.warn({ err: error }, "Cleanup of orphaned data failed");
				throw error;
			}
		};
	};

	getCleanupRetentionJob = () => {
		return async () => {
			try {
				const settings = await this.settingsService.getDBSettings();
				await this.checkService.applyRetention(settings.checkTTL, settings.rollupTTL);
			} catch (error: unknown) {
				this.logger.error({ err: error }, "Retention cleanup failed");
			}
		};
	};

	getRollupChecksJob = () => {
		return async () => {
			try {
				await this.checkRollupService.rollUpClosedBuckets();
			} catch (error: unknown) {
				this.logger.error({ err: error }, "Check rollup failed");
			}
		};
	};
}
