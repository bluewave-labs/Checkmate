import type { IApiKeysRepository } from "@/domain/api-keys/api-key.repository.interface.js";
import {
	API_KEY_ID_BYTES,
	API_KEY_LAST_USED_INTERVAL_MS,
	API_KEY_SECRET_BYTES,
	formatApiKey,
	toApiKeyRole,
	parseApiKey,
	type ApiKey,
	type ApiKeyRole,
} from "@/domain/api-keys/api-key.type.js";
import type { IEncryptionService } from "@/service/encryption/encryptionService.js";

export interface IApiKeysService {
	createApiKey(args: {
		teamId: string;
		userId: string;
		name: string;
		role?: ApiKeyRole;
		scopes: string[];
		expiresAt?: string;
	}): Promise<{ apiKey: ApiKey; key: string }>;
	getApiKeysByTeamId(teamId: string): Promise<ApiKey[]>;
	deleteApiKey(apiKeyId: string, teamId: string): Promise<ApiKey>;
	authenticate(key: string): Promise<ApiKey | null>;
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
		role,
		scopes,
		expiresAt,
	}: {
		teamId: string;
		userId: string;
		name: string;
		role?: ApiKeyRole;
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
			role: role ?? toApiKeyRole(scopes),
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

	authenticate = async (key: string): Promise<ApiKey | null> => {
		const parsed = parseApiKey(key);
		if (!parsed) return null;

		const hashedSecret = this.encryptionService.hash(parsed.secret);
		const apiKey = await this.apiKeysRepository.findByCredentials(parsed.keyId, hashedSecret);
		if (!apiKey) return null;

		const now = Date.now();
		if (apiKey.expiresAt && new Date(apiKey.expiresAt).getTime() <= now) return null;

		if (!apiKey.lastUsedAt || now - new Date(apiKey.lastUsedAt).getTime() >= API_KEY_LAST_USED_INTERVAL_MS) {
			await this.apiKeysRepository.updateLastUsedAt(apiKey.id, new Date(now));
		}
		return apiKey;
	};
}
