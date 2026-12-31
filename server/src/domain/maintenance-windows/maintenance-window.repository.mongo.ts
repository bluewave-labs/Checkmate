import type { MaintenanceWindow } from "@/domain/maintenance-windows/maintenance-window.type.js";
import { type MaintenanceWindowDocument, MaintenanceWindowModel } from "@/domain/maintenance-windows/maintenance-window.model.js";
import { IMaintenanceWindowsRepository } from "./maintenance-window.repository.interface.js";
import { SortOrder } from "mongoose";
import { AppError } from "@/utils/AppError.js";
import { toStringId, toDateString } from "@/utils/mongoMappers.js";
import { maintenanceWindowErrors } from "@/domain/maintenance-windows/maintenance-window.errors.js";
import { MongoRepository } from "@/db/db.mongo.repository.base.js";

const SERVICE_NAME = "MaintenanceWindowsRepository";

class MongoMaintenanceWindowsRepository extends MongoRepository implements IMaintenanceWindowsRepository {
	static SERVICE_NAME = SERVICE_NAME;

	private mapDocuments = (documents: MaintenanceWindowDocument[]): MaintenanceWindow[] => {
		if (!documents?.length) {
			return [];
		}
		return documents.map((doc) => this.toEntity(doc));
	};

	private toEntity = (doc: MaintenanceWindowDocument): MaintenanceWindow => {
		return {
			id: toStringId(doc._id),
			monitorIds: doc.monitorIds.map(toStringId),
			teamId: toStringId(doc.teamId),
			active: doc.active,
			name: doc.name,
			...(doc.description !== undefined ? { description: doc.description } : {}),
			duration: doc.duration,
			durationUnit: doc.durationUnit,
			repeat: doc.repeat,
			start: toDateString(doc.start),
			end: toDateString(doc.end),
			createdAt: toDateString(doc.createdAt),
			updatedAt: toDateString(doc.updatedAt),
		};
	};

	create = async (data: Partial<MaintenanceWindow>): Promise<MaintenanceWindow> => {
		const maintenanceWindow = new MaintenanceWindowModel(data);

		// If the maintenance window is a one time window, set the expiry to the end date
		if (maintenanceWindow.repeat === 0) {
			maintenanceWindow.expiry = maintenanceWindow.end;
		}
		const result = await maintenanceWindow.save();
		return this.toEntity(result);
	};

	findById = async (id: string, teamId: string): Promise<MaintenanceWindow> => {
		const maintenanceWindow = await MaintenanceWindowModel.findOne({
			_id: id,
			teamId: teamId,
		});
		if (!maintenanceWindow) {
			throw new AppError(maintenanceWindowErrors.notFound, { service: SERVICE_NAME });
		}
		return this.toEntity(maintenanceWindow);
	};

	findByMonitorIds = async (monitorIds: string[], teamId: string, excludeId?: string): Promise<MaintenanceWindow[]> => {
		const query: Record<string, unknown> = {
			monitorIds: { $in: monitorIds },
			teamId,
		};
		if (excludeId) {
			query._id = { $ne: this.toObjectId(excludeId) };
		}
		const maintenanceWindows = await MaintenanceWindowModel.find(query);
		return this.mapDocuments(maintenanceWindows);
	};

	findByMonitorId = async (monitorId: string, teamId: string): Promise<MaintenanceWindow[]> => {
		const maintenanceWindows = await MaintenanceWindowModel.find({
			monitorIds: monitorId,
			teamId: teamId,
		});
		return this.mapDocuments(maintenanceWindows);
	};

	findByTeamId = async (
		teamId: string,
		page: number,
		rowsPerPage: number,
		field?: string,
		order?: string,
		active?: boolean
	): Promise<MaintenanceWindow[]> => {
		const maintenanceQuery: Record<string, unknown> = { teamId };

		if (active !== undefined) maintenanceQuery.active = active;

		// Pagination
		let skip = 0;
		if (page && rowsPerPage) {
			skip = page * rowsPerPage;
		}

		// Sorting
		const sort: Record<string, SortOrder> = {};
		if (field !== undefined && order !== undefined) {
			sort[field] = order === "asc" ? 1 : -1;
		}

		const maintenanceWindows = await MaintenanceWindowModel.find(maintenanceQuery).skip(skip).limit(rowsPerPage).sort(sort);
		return this.mapDocuments(maintenanceWindows);
	};

	updateById = async (id: string, teamId: string, data: Partial<MaintenanceWindow>): Promise<MaintenanceWindow> => {
		const maintenanceWindow = await MaintenanceWindowModel.findOne({
			_id: this.toObjectId(id),
			teamId: this.toObjectId(teamId),
		});
		if (!maintenanceWindow) {
			throw new AppError(maintenanceWindowErrors.notFound, { service: SERVICE_NAME });
		}

		maintenanceWindow.set(data);

		maintenanceWindow.set("expiry", maintenanceWindow.repeat === 0 ? maintenanceWindow.end : undefined);

		const result = await maintenanceWindow.save();
		return this.toEntity(result);
	};

	deleteById = async (id: string, teamId: string): Promise<MaintenanceWindow> => {
		const deleted = await MaintenanceWindowModel.findOneAndDelete({
			_id: this.toObjectId(id),
			teamId: this.toObjectId(teamId),
		});
		if (!deleted) {
			throw new AppError(maintenanceWindowErrors.notFound, { service: SERVICE_NAME });
		}

		return this.toEntity(deleted);
	};

	removeMonitorFromMaintenanceWindows = async (monitorId: string, teamId: string): Promise<number> => {
		const monitorObjectId = this.toObjectId(monitorId);
		const res = await MaintenanceWindowModel.updateMany(
			{ teamId: this.toObjectId(teamId), monitorIds: monitorObjectId },
			{ $pull: { monitorIds: monitorObjectId } }
		);
		return res.modifiedCount;
	};

	countByTeamId = async (teamId: string, active?: boolean) => {
		const maintenanceQuery: Record<string, unknown> = { teamId };

		if (active !== undefined) maintenanceQuery.active = active;

		return await MaintenanceWindowModel.countDocuments(maintenanceQuery);
	};
}

export default MongoMaintenanceWindowsRepository;
