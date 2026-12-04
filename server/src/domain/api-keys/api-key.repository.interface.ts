import type { ApiKey, NewApiKey } from "@/domain/api-keys/api-key.type.js";

export interface IApiKeysRepository {
	//create
	create(apiKey: NewApiKey): Promise<ApiKey>;
	//read
	findByTeamId(teamId: string): Promise<ApiKey[]>;
	findByCredentials(keyId: string, secretHash: string): Promise<ApiKey | null>;
	//update
	updateLastUsedAt(apiKeyId: string, lastUsedAt: Date): Promise<void>;
	//delete
	delete(apiKeyId: string, teamId: string): Promise<ApiKey>;
}
