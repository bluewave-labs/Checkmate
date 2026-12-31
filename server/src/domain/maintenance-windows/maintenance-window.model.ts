import { Schema, model, type Types } from "mongoose";
import { DurationUnits, type MaintenanceWindow } from "@/domain/maintenance-windows/maintenance-window.type.js";

type MaintenanceWindowDocumentBase = Omit<MaintenanceWindow, "id" | "monitorIds" | "teamId" | "start" | "end" | "createdAt" | "updatedAt"> & {
	monitorIds: Types.ObjectId[];
	teamId: Types.ObjectId;
	start: Date;
	end: Date;
	expiry?: Date;
	createdAt: Date;
	updatedAt: Date;
};

interface MaintenanceWindowDocument extends MaintenanceWindowDocumentBase {
	_id: Types.ObjectId;
}

const MaintenanceWindowSchema = new Schema<MaintenanceWindowDocument>(
	{
		monitorIds: {
			type: [Schema.Types.ObjectId],
			ref: "Monitor",
			index: true,
		},
		teamId: {
			type: Schema.Types.ObjectId,
			ref: "Team",
			immutable: true,
		},
		active: {
			type: Boolean,
			default: true,
		},
		name: {
			type: String,
		},
		description: {
			type: String,
		},
		duration: {
			type: Number,
		},
		durationUnit: {
			type: String,
			enum: DurationUnits,
		},
		repeat: {
			type: Number,
		},
		start: {
			type: Date,
		},
		end: {
			type: Date,
		},
		expiry: {
			type: Date,
			index: { expires: "0s" },
		},
	},
	{
		timestamps: true,
	}
);

const MaintenanceWindowModel = model<MaintenanceWindowDocument>("MaintenanceWindow", MaintenanceWindowSchema);

export type { MaintenanceWindowDocument };
export { MaintenanceWindowModel };
export default MaintenanceWindowModel;
