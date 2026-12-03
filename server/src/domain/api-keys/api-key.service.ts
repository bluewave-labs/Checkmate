import type { IApiKeysRepository } from "@/domain/api-keys/api-key.repository.interface.js";
import { API_KEY_ID_BYTES, API_KEY_SECRET_BYTES, formatApiKey, type ApiKey } from "@/domain/api-keys/api-key.type.js";
import type { IEncryptionService } from "@/service/encryption/encryptionService.js";

export interface IApiKeysService {
	createApiKey(args: {
		teamId: string;
		userId: string;
		name: string;
		scopes: string[];
		expiresAt?: string;
	}): Promise<{ apiKey: ApiKey; key: string }>;
	getApiKeysByTeamId(teamId: string): Promise<ApiKey[]>;
	deleteApiKey(apiKeyId: string, teamId: string): Promise<ApiKey>;
}

export class ApiKeysService implements IApiKeysService {
	constructor(
		private apiKeysRepository: IApiKeysRepository,
		private encryptionService: IEncryptionService
	) {}

	createApiKey = async ({
		teamId,
		userId,
		name,
		scopes,
		expiresAt,
	}: {
		teamId: string;
		userId: string;
		name: string;
		scopes: string[];
		expiresAt?: string;
	}) => {
		const keyId = this.encryptionService.getRandomToken(API_KEY_ID_BYTES);
		const secret = this.encryptionService.getRandomToken(API_KEY_SECRET_BYTES);
		const secretHash = this.encryptionService.hash(secret);
		const apiKey = await this.apiKeysRepository.create({
			teamId,
			createdBy: userId,
			name,
			keyId,
			secretHash,
			scopes,
			expiresAt,
		});
		const formattedKey = formatApiKey(keyId, secret);
		return { apiKey, key: formattedKey };
	};

	getApiKeysByTeamId = async (teamId: string): Promise<ApiKey[]> => {
		return await this.apiKeysRepository.findByTeamId(teamId);
	};

	deleteApiKey = async (apiKeyId: string, teamId: string): Promise<ApiKey> => {
		return await this.apiKeysRepository.delete(apiKeyId, teamId);
	};
}
