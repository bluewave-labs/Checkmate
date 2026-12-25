import { Schema, model, type Types } from "mongoose";
import type { Group as GroupEntity } from "@/domain/groups/group.type.js";

type GroupDocumentBase = Omit<GroupEntity, "id" | "teamId" | "createdAt" | "updatedAt">;

interface GroupDocument extends GroupDocumentBase {
	_id: Types.ObjectId;
	teamId: Types.ObjectId;
	createdAt: Date;
	updatedAt: Date;
}

const GroupSchema = new Schema<GroupDocument>(
	{
		teamId: {
			type: Schema.Types.ObjectId,
			ref: "Team",
			immutable: true,
			required: true,
		},
		name: { type: String, required: true, trim: true, maxLength: 50 },
	},
	{ timestamps: true }
);

GroupSchema.index({ teamId: 1, name: 1 }, { unique: true });

const GroupModel = model<GroupDocument>("Group", GroupSchema);

export type { GroupDocument };
export { GroupModel };
export default GroupModel;
