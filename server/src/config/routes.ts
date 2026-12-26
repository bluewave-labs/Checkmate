import type { Application } from "express";
import { createVerifyJWT } from "../api/middleware/verifyJWT.js";
import { createVerifyApiKey } from "../api/middleware/verifyApiKey.js";
import { createVerifyStatusPageAccess } from "../api/middleware/verifyStatusPageAccess.js";
import { apiKeyLimiter, authApiLimiter, heartbeatApiLimiter, heartbeatCreateLimiter } from "../api/middleware/rateLimiter.js";
import type { InitializedControllers } from "./controllers.js";
import type { ApiServices } from "@/config/services.api.js";
import { createVerifyMcpApiKey } from "../api/middleware/verifyMcpApiKey.js";
import { createRequireMcpEnabled } from "@/api/middleware/requireMcpEnabled.js";
import { collectMcpTools, createMcpRequestHandler } from "@/api/mcp/mcpHandler.js";

import { AuthMiddlewareLookup, buildRouter } from "@/api/routes/buildRouter.js";

import { tagRoutes } from "@/api/routes/tagRoutes.js";
import { groupRoutes } from "@/api/routes/groupRoutes.js";
import { authRoutes } from "@/api/routes/authRoutes.js";
import { checkRoutes } from "@/api/routes/checkRoutes.js";
import { diagnosticRoutes } from "@/api/routes/diagnosticRoutes.js";
import { geoCheckRoutes } from "@/api/routes/geoCheckRoutes.js";
import { incidentRoutes } from "@/api/routes/incidentRoutes.js";
import { inviteRoutes } from "@/api/routes/inviteRoutes.js";
import { maintenanceWindowRoutes } from "@/api/routes/maintenanceWindowRoutes.js";
import { monitorRoutes } from "@/api/routes/monitorRoutes.js";
import { notificationRoutes } from "@/api/routes/notificationRoutes.js";
import { proxyRoutes } from "@/api/routes/proxyRoutes.js";
import { queueRoutes } from "@/api/routes/queueRoutes.js";
import { settingsRoutes } from "@/api/routes/settingsRoutes.js";
import { statusPageRoutes } from "@/api/routes/statusPageRoutes.js";
import { logRoutes } from "@/api/routes/logRoutes.js";
import { egressRoutes } from "@/api/routes/egressRoutes.js";
import { heartbeatRoutes } from "@/api/routes/heartbeatRoutes.js";
import { teamRoutes } from "@/api/routes/teamRoutes.js";
import { connectRoutes } from "@/api/routes/connectRoutes.js";
import { apiKeyRoutes } from "@/api/routes/apiKeyRoutes.js";

export const setupRoutes = (app: Application, controllers: InitializedControllers, apiServices: ApiServices) => {
	const verifyJWT = createVerifyJWT(apiServices.settingsService, apiServices.usersRepository);
	const verifyStatusPageAccess = createVerifyStatusPageAccess(apiServices.statusPagesRepository, verifyJWT);
	const verifyApiKey = createVerifyApiKey(apiServices.apiKeysService, verifyJWT);

	// Lookup for auth middleware
	const authMiddlewareLookup: AuthMiddlewareLookup = {
		jwt: verifyJWT,
		statusPage: verifyStatusPageAccess,
		apiKey: (scope) => [verifyApiKey(scope), apiKeyLimiter],
	};

	app.use("/api/v1/auth", authApiLimiter, buildRouter(authRoutes, controllers.authController, authMiddlewareLookup));
	app.use("/api/v1/monitors", buildRouter(monitorRoutes, controllers.monitorController, authMiddlewareLookup));
	app.use("/api/v1/settings", buildRouter(settingsRoutes, controllers.settingsController, authMiddlewareLookup));
	app.use("/api/v1/checks", buildRouter(checkRoutes, controllers.checkController, authMiddlewareLookup));
	app.use("/api/v1/geo-checks", buildRouter(geoCheckRoutes, controllers.geoCheckController, authMiddlewareLookup));
	app.use("/api/v1/invite", buildRouter(inviteRoutes, controllers.inviteController, authMiddlewareLookup));
	app.use("/api/v1/maintenance-window", buildRouter(maintenanceWindowRoutes, controllers.maintenanceWindowController, authMiddlewareLookup));
	app.use("/api/v1/queue", buildRouter(queueRoutes, controllers.queueController, authMiddlewareLookup));
	app.use("/api/v1/logs", buildRouter(logRoutes, controllers.logController, authMiddlewareLookup));
	app.use("/api/v1/status-page", buildRouter(statusPageRoutes, controllers.statusPageController, authMiddlewareLookup));
	app.use("/api/v1/notifications", buildRouter(notificationRoutes, controllers.notificationController, authMiddlewareLookup));
	app.use("/api/v1/tags", buildRouter(tagRoutes, controllers.tagController, authMiddlewareLookup));
	app.use("/api/v1/groups", buildRouter(groupRoutes, controllers.groupController, authMiddlewareLookup));
	app.use("/api/v1/diagnostic", buildRouter(diagnosticRoutes, controllers.diagnosticController, authMiddlewareLookup));
	app.use("/api/v1/incidents", buildRouter(incidentRoutes, controllers.incidentController, authMiddlewareLookup));
	app.use("/api/v1/proxies", buildRouter(proxyRoutes, controllers.proxyController, authMiddlewareLookup));
	app.use("/api/v1/egress", buildRouter(egressRoutes, controllers.egressController, authMiddlewareLookup));
	app.use(
		"/api/v1/heartbeat",
		heartbeatApiLimiter,
		heartbeatCreateLimiter,
		buildRouter(heartbeatRoutes, controllers.heartbeatController, authMiddlewareLookup)
	);
	app.use("/api/v1/teams", buildRouter(teamRoutes, controllers.teamController, authMiddlewareLookup));
	app.use("/api/v1/connect", buildRouter(connectRoutes, controllers.connectController, authMiddlewareLookup));
	app.use("/api/v1/api-keys", buildRouter(apiKeyRoutes, controllers.apiKeyController, authMiddlewareLookup));

	const mcpTools = [
		...collectMcpTools(monitorRoutes, controllers.monitorController),
		...collectMcpTools(incidentRoutes, controllers.incidentController),
		...collectMcpTools(checkRoutes, controllers.checkController),
		...collectMcpTools(maintenanceWindowRoutes, controllers.maintenanceWindowController),
		...collectMcpTools(notificationRoutes, controllers.notificationController),
		...collectMcpTools(tagRoutes, controllers.tagController),
		...collectMcpTools(groupRoutes, controllers.groupController),
		...collectMcpTools(statusPageRoutes, controllers.statusPageController),
		...collectMcpTools(diagnosticRoutes, controllers.diagnosticController),
	];
	app.all(
		"/api/v1/mcp",
		createRequireMcpEnabled(apiServices.settingsService),
		createVerifyMcpApiKey(apiServices.apiKeysService),
		apiKeyLimiter,
		createMcpRequestHandler(mcpTools, apiServices.logger)
	);
};
