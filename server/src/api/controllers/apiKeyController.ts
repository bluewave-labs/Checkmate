import { RequestHandler } from "express";
import { IApiKeysService } from "@/domain/api-keys/api-key.service.js";
import { Handler, requireTeamId, requireUserId } from "./controllerUtils.js";
import { createApiKeyBodyValidation, deleteApiKeyParamValidation } from "@/api/validation/index.js";
import { apiKeyErrors } from "@/domain/api-keys/api-key.errors.js";
import { AppError } from "@/utils/AppError.js";
import { APP_VERSION } from "@/utils/appVersion.js";

const SERVICE_NAME = "ApiKeysController";

export interface IApiKeysController {
	createApiKey: RequestHandler;
	getApiKeysByTeamId: RequestHandler;
	deleteApiKey: RequestHandler;
	getCurrentApiKey: RequestHandler;
}

class ApiKeysController implements IApiKeysController {
	constructor(private apiKeysService: IApiKeysService) {}

	createApiKey: Handler = async (req, res) => {
		const { name, role, scopes, expiresAt } = createApiKeyBodyValidation.parse(req.body);
		const teamId = requireTeamId(req.user?.teamId);
		const userId = requireUserId(req.user?.id);
		const data = await this.apiKeysService.createApiKey({ teamId, userId, name, role, scopes, expiresAt });
		res.json({ success: true, msg: "API key created successfully", data });
	};

	getApiKeysByTeamId: Handler = async (req, res) => {
		const teamId = requireTeamId(req.user?.teamId);
		const data = await this.apiKeysService.getApiKeysByTeamId(teamId);
		res.json({ success: true, msg: "API keys retrieved successfully", data });
	};

	deleteApiKey: Handler = async (req, res) => {
		const teamId = requireTeamId(req.user?.teamId);
		const { id: apiKeyId } = deleteApiKeyParamValidation.parse(req.params);
		await this.apiKeysService.deleteApiKey(apiKeyId, teamId);
		res.json({ success: true, msg: "API key deleted successfully" });
	};

	getCurrentApiKey: Handler = async (req, res) => {
		if (!req.apiKey) throw new AppError(apiKeyErrors.keyRequired, { service: SERVICE_NAME });
		const { teamId, name, role, scopes } = req.apiKey;
		res.json({ success: true, msg: "API key retrieved successfully", data: { version: APP_VERSION, teamId, name, role, scopes } });
	};
}

export default ApiKeysController;
