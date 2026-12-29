import { DiagnosticService, IDiagnosticService } from "@/domain/diagnostics/diagnostic.service.js";
import { IInviteService, InviteService } from "@/domain/invites/invite.service.js";
import { IMaintenanceWindowService, MaintenanceWindowService } from "@/domain/maintenance-windows/maintenance-window.service.js";
import { IMonitorService, MonitorService } from "@/domain/monitors/monitor.service.js";
import { IStatusPageService, StatusPageService, type StatusPageMonitorExpiration } from "@/domain/status-pages/status-page.service.js";
import { ITagsService, TagsService } from "@/domain/tags/tag.service.js";
import { IGroupsService, GroupsService } from "@/domain/groups/group.service.js";
import { IApiKeysService, ApiKeysService } from "@/domain/api-keys/api-key.service.js";
import { IUserService, UserService } from "@/domain/users/user.service.js";
import { IJobScheduler } from "@/worker/worker.interface.js";
import { ProxiesService, IProxiesService } from "@/domain/proxies/proxy.service.js";
import { EgressStateService, IEgressStateService } from "@/domain/egress/egress-state.service.js";
import { HeartbeatService, IHeartbeatService } from "@/domain/heartbeat/heartbeat.service.js";
import { TeamService, ITeamService } from "@/domain/teams/team.service.js";
import { AppVersionService, IAppVersionService } from "@/domain/app-version/app-version.service.js";
import { ConnectService, IConnectService } from "@/domain/connect/connect.service.js";
import { ConnectTunnel } from "@/domain/connect/connect-tunnel.js";
import { ConnectApiService } from "@/domain/connect/connect-api.service.js";
import { SharedServices } from "@/config/services.shared.js";

// Third-party
import jwt from "jsonwebtoken";
import got from "got";
import crypto from "crypto";
import { games } from "gamedig";
import WebSocket from "ws";
import sslChecker from "ssl-checker";
import * as whoiser from "whoiser";
import { fetchMonitorCertificate, fetchMonitorDomain } from "@/api/controllers/controllerUtils.js";

export interface ApiServices extends SharedServices {
	worker: IJobScheduler; // control-plane handle only (DBQueueWorker in all-in-one, bare JobScheduler in API-only)
	userService: IUserService;
	monitorService: IMonitorService;
	maintenanceWindowService: IMaintenanceWindowService;
	inviteService: IInviteService;
	statusPageService: IStatusPageService;
	tagsService: ITagsService;
	groupsService: IGroupsService;
	diagnosticService: IDiagnosticService;
	proxiesService: IProxiesService;
	egressStateService: IEgressStateService;
	heartbeatService: IHeartbeatService;
	teamService: ITeamService;
	appVersionService: IAppVersionService;
	connectService: IConnectService;
	apiKeysService: IApiKeysService;
}

export const buildApi = (shared: SharedServices, jobScheduler: IJobScheduler): ApiServices => {
	const {
		logger,
		settingsService,
		checkService,
		emailService,
		monitorsRepository,
		checksRepository,
		checkRollupsRepository,
		geoChecksRepository,
		dockerLogsRepository,
		monitorStatsRepository,
		statusPagesRepository,
		usersRepository,
		invitesRepository,
		recoveryTokensRepository,
		settingsRepository,
		tagsRepository,
		groupsRepository,
		incidentsRepository,
		teamsRepository,
		maintenanceWindowsRepository,
		jobsRepository,
		proxiesRepository,
		queueWorkersRepository,
		connectRepository,
		diagnosticsRepository,
		encryptionService,
		apiKeysRepository,
	} = shared;

	const userService = new UserService({
		crypto,
		emailService,
		settingsService,
		logger,
		jwt,
		scheduler: jobScheduler,
		monitorsRepository,
		usersRepository,
		invitesRepository,
		recoveryTokensRepository,
		settingsRepository,
		teamsRepository,
	});

	// ***********************
	//  Business services
	// ***********************

	const monitorService = new MonitorService({
		scheduler: jobScheduler,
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
		encryptionService: shared.encryptionService,
		groupsRepository,
	});

	const maintenanceWindowService = new MaintenanceWindowService({
		monitorsRepository,
		maintenanceWindowsRepository,
		jobsRepository,
		scheduler: jobScheduler,
	});

	const inviteService = new InviteService({
		invitesRepository,
		settingsService,
		emailService,
	});

	const statusPageService = new StatusPageService(
		statusPagesRepository,
		settingsService,
		monitorsRepository,
		checksRepository,
		incidentsRepository,
		async (monitor): Promise<StatusPageMonitorExpiration> => {
			const [certificateResult, domainResult] = await Promise.allSettled([
				fetchMonitorCertificate(sslChecker, monitor),
				fetchMonitorDomain(whoiser, monitor),
			]);

			if (certificateResult.status === "rejected") {
				logger.warn({ err: certificateResult.reason, monitorId: monitor.id }, "Unable to fetch SSL certificate expiration for status page");
			}
			if (domainResult.status === "rejected") {
				logger.warn({ err: domainResult.reason, monitorId: monitor.id }, "Unable to fetch domain expiration for status page");
			}

			const certificate = certificateResult.status === "fulfilled" ? certificateResult.value : null;
			const domain = domainResult.status === "fulfilled" ? domainResult.value : null;
			return {
				certificateDate: certificate ? new Date(certificate.validTo).toISOString() : null,
				domain: domain?.domain ?? null,
				expiryDate: domain?.expiryDate ?? null,
			};
		}
	);
	const tagsService = new TagsService(tagsRepository, monitorsRepository);
	const groupsService = new GroupsService(groupsRepository, monitorsRepository);
	const diagnosticService = new DiagnosticService(diagnosticsRepository, logger);
	const proxiesService = new ProxiesService(proxiesRepository, monitorsRepository, settingsService);
	const egressStateService = new EgressStateService(queueWorkersRepository, settingsService);
	const heartbeatService = new HeartbeatService({
		logger,
		teamsRepository,
		encryptionService,
		monitorsRepository,
		maintenanceWindowsRepository,
		jobsRepository,
		checkService,
		scheduler: jobScheduler,
		usersRepository,
		monitorService,
	});
	const teamService = new TeamService({ logger, teamsRepository, encryptionService });
	const appVersionService = new AppVersionService(got, logger);
	const connectTunnel = new ConnectTunnel(WebSocket, got, settingsService, logger);
	const connectApiService = new ConnectApiService(got, settingsService, logger);
	const connectService = new ConnectService(
		connectRepository,
		encryptionService,
		settingsService,
		connectTunnel,
		connectApiService,
		queueWorkersRepository,
		jobScheduler,
		logger
	);
	const apiKeysService = new ApiKeysService(apiKeysRepository, encryptionService);
	return {
		...shared,
		worker: jobScheduler,
		userService,
		monitorService,
		maintenanceWindowService,
		inviteService,
		statusPageService,
		tagsService,
		groupsService,
		diagnosticService,
		proxiesService,
		egressStateService,
		heartbeatService,
		teamService,
		appVersionService,
		connectService,
		apiKeysService,
	};
};
