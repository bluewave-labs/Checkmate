import MonitorController from "../api/controllers/monitorController.js";
import AuthController from "../api/controllers/authController.js";
import SettingsController from "../api/controllers/settingsController.js";
import CheckController from "../api/controllers/checkController.js";
import GeoCheckController from "../api/controllers/geoCheckController.js";
import InviteController from "../api/controllers/inviteController.js";
import MaintenanceWindowController from "../api/controllers/maintenanceWindowController.js";
import QueueController from "../api/controllers/queueController.js";
import LogController from "../api/controllers/logController.js";
import StatusPageController from "../api/controllers/statusPageController.js";
import NotificationController from "../api/controllers/notificationController.js";
import TagsController from "../api/controllers/tagController.js";
import GroupsController from "../api/controllers/groupController.js";
import DiagnosticController from "../api/controllers/diagnosticController.js";
import IncidentController from "../api/controllers/incidentController.js";
import ProxyController from "@/api/controllers/proxyController.js";
import EgressController from "@/api/controllers/egressController.js";
import HeartbeatController from "@/api/controllers/heartbeatController.js";
import TeamController from "@/api/controllers/teamController.js";
import ConnectController from "@/api/controllers/connectController.js";
import ApiKeysController from "../api/controllers/apiKeyController.js";
import { ApiServices } from "@/config/services.api.js";

export interface InitializedControllers {
	authController: AuthController;
	monitorController: MonitorController;
	settingsController: SettingsController;
	checkController: CheckController;
	geoCheckController: GeoCheckController;
	inviteController: InviteController;
	maintenanceWindowController: MaintenanceWindowController;
	queueController: QueueController;
	logController: LogController;
	statusPageController: StatusPageController;
	notificationController: NotificationController;
	tagController: TagsController;
	groupController: GroupsController;
	diagnosticController: DiagnosticController;
	incidentController: IncidentController;
	proxyController: ProxyController;
	egressController: EgressController;
	heartbeatController: HeartbeatController;
	teamController: TeamController;
	connectController: ConnectController;
	apiKeyController: ApiKeysController;
}
export const initializeControllers = (apiServices: ApiServices): InitializedControllers => {
	return {
		authController: new AuthController(apiServices.userService),
		monitorController: new MonitorController(apiServices.monitorService, apiServices.notificationsService),
		settingsController: new SettingsController(
			apiServices.settingsService,
			apiServices.emailService,
			apiServices.proxiesService,
			apiServices.appVersionService,
			apiServices.checkService
		),
		checkController: new CheckController(apiServices.checkService),
		geoCheckController: new GeoCheckController(apiServices.geoChecksService),
		inviteController: new InviteController(apiServices.inviteService),
		maintenanceWindowController: new MaintenanceWindowController(apiServices.maintenanceWindowService),
		queueController: new QueueController(apiServices.worker),
		logController: new LogController(apiServices.logger),
		statusPageController: new StatusPageController(apiServices.statusPageService),
		notificationController: new NotificationController(apiServices.notificationsService, apiServices.monitorsRepository),
		tagController: new TagsController(apiServices.tagsService),
		groupController: new GroupsController(apiServices.groupsService),
		diagnosticController: new DiagnosticController(apiServices.diagnosticService),
		incidentController: new IncidentController(apiServices.incidentService),
		proxyController: new ProxyController(apiServices.proxiesService),
		egressController: new EgressController(apiServices.egressStateService),
		heartbeatController: new HeartbeatController(apiServices.heartbeatService),
		teamController: new TeamController(apiServices.teamService),
		connectController: new ConnectController(apiServices.connectService),
		apiKeyController: new ApiKeysController(apiServices.apiKeysService),
	};
};
