import type { ApiKey, NewApiKey } from "@/domain/api-keys/api-key.type.js";

export interface IApiKeysRepository {
	//create
	create(apiKey: NewApiKey): Promise<ApiKey>;
	//read
	findByTeamId(teamId: string): Promise<ApiKey[]>;
	//delete
	delete(apiKeyId: string, teamId: string): Promise<ApiKey>;
}
