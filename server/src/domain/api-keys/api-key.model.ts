import { Schema, model, type Types } from "mongoose";
import { ApiKeyRoles, type ApiKey as ApiKeyEntity } from "@/domain/api-keys/api-key.type.js";

type ApiKeyDocumentBase = Omit<ApiKeyEntity, "id" | "teamId" | "createdBy" | "expiresAt" | "lastUsedAt" | "createdAt" | "updatedAt">;

interface ApiKeyDocument extends ApiKeyDocumentBase {
	_id: Types.ObjectId;
	teamId: Types.ObjectId;
	createdBy: Types.ObjectId;
	secretHash?: string;
	expiresAt?: Date;
	lastUsedAt?: Date;
	createdAt: Date;
	updatedAt: Date;
}

const ApiKeySchema = new Schema<ApiKeyDocument>(
	{
		teamId: {
			type: Schema.Types.ObjectId,
			ref: "Team",
			immutable: true,
			required: true,
			index: true,
		},
		createdBy: {
			type: Schema.Types.ObjectId,
			ref: "User",
			immutable: true,
			required: true,
		},
		name: { type: String, required: true },
		keyId: { type: String, immutable: true, required: true, unique: true },
		secretHash: { type: String, immutable: true, required: true, select: false },
		role: { type: String, enum: ApiKeyRoles, required: true },
		scopes: { type: [String], required: true },
		expiresAt: { type: Date },
		lastUsedAt: { type: Date },
	},
	{ timestamps: true }
);

const ApiKeyModel = model<ApiKeyDocument>("ApiKey", ApiKeySchema);

export type { ApiKeyDocument };
export { ApiKeyModel };
export default ApiKeyModel;
