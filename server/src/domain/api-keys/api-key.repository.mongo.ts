import type { IApiKeysRepository } from "@/domain/api-keys/api-key.repository.interface.js";
import type { ApiKey, NewApiKey } from "@/domain/api-keys/api-key.type.js";
import { ApiKeyDocument, ApiKeyModel } from "@/domain/api-keys/api-key.model.js";
import { apiKeyErrors } from "@/domain/api-keys/api-key.errors.js";
import { AppError } from "@/utils/AppError.js";
import { toStringId, toDateString, toOptionalDateString } from "@/utils/mongoMappers.js";
import { MongoRepository } from "@/db/db.mongo.repository.base.js";

const SERVICE_NAME = "ApiKeysRepository";

class MongoApiKeysRepository extends MongoRepository implements IApiKeysRepository {
	static SERVICE_NAME = SERVICE_NAME;

	private toEntity = (doc: ApiKeyDocument): ApiKey => {
		return {
			id: toStringId(doc._id),
			teamId: toStringId(doc.teamId),
			createdBy: toStringId(doc.createdBy),
			name: doc.name,
			keyId: doc.keyId,
			role: doc.role ?? "user",
			scopes: doc.scopes,
			expiresAt: toOptionalDateString(doc.expiresAt),
			lastUsedAt: toOptionalDateString(doc.lastUsedAt),
			createdAt: toDateString(doc.createdAt),
			updatedAt: toDateString(doc.updatedAt),
		};
	};

	create = async (apiKey: NewApiKey): Promise<ApiKey> => {
		const created = await ApiKeyModel.create({ ...apiKey });
		return this.toEntity(created);
	};

	findByTeamId = async (teamId: string): Promise<ApiKey[]> => {
		const apiKeys = await ApiKeyModel.find({ teamId }).sort({ createdAt: -1 });
		return apiKeys.map(this.toEntity);
	};

	findByCredentials = async (keyId: string, secretHash: string): Promise<ApiKey | null> => {
		const apiKey = await ApiKeyModel.findOne({ keyId, secretHash });
		if (!apiKey) return null;
		return this.toEntity(apiKey);
	};

	updateLastUsedAt = async (apiKeyId: string, lastUsedAt: Date): Promise<void> => {
		await ApiKeyModel.updateOne({ _id: apiKeyId }, { $set: { lastUsedAt } }, { timestamps: false });
	};

	delete = async (apiKeyId: string, teamId: string): Promise<ApiKey> => {
		const deleted = await ApiKeyModel.findOneAndDelete({ _id: apiKeyId, teamId });
		if (!deleted) {
			throw new AppError(apiKeyErrors.notFound, { service: SERVICE_NAME });
		}
		return this.toEntity(deleted);
	};
}

export default MongoApiKeysRepository;
