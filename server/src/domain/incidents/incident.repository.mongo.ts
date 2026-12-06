import { IncidentModel } from "@/domain/incidents/incident.model.js";
import type { IncidentDocument } from "@/domain/incidents/incident.model.js";
import type { Incident, IncidentSummary, IncidentSummaryItem } from "@/domain/incidents/incident.type.js";
import type { IIncidentsRepository } from "@/domain/incidents/incident.repository.interface.js";
import { AppError, internalError } from "@/utils/AppError.js";
import { toStringId, toDateString } from "@/utils/mongoMappers.js";
import { incidentErrors } from "@/domain/incidents/incident.errors.js";
import { MS_PER_HOUR } from "@/utils/time.js";
import { MongoRepository } from "@/db/db.mongo.repository.base.js";
import { PipelineStage } from "mongoose";

const SERVICE_NAME = "IncidentsRepository";

class MongoIncidentsRepository extends MongoRepository implements IIncidentsRepository {
	static SERVICE_NAME = SERVICE_NAME;

	private buildMatchStage({
		teamId,
		startDate,
		status,
		monitorId,
		resolutionType,
	}: {
		teamId: string;
		startDate: Date | undefined;
		status?: boolean;
		monitorId?: string;
		resolutionType?: string;
	}): Record<string, unknown> {
		const matchStage: Record<string, unknown> = {
			teamId: this.toObjectId(teamId),
			...(status !== undefined && { status }),
			...(monitorId && { monitorId: this.toObjectId(monitorId) }),
			...(resolutionType && { resolutionType }),
		};

		if (startDate) {
			matchStage.createdAt = { $gte: startDate };
		}
		return matchStage;
	}

	private toEntity = (doc: IncidentDocument): Incident => {
		return {
			id: toStringId(doc._id),
			monitorId: toStringId(doc.monitorId),
			teamId: toStringId(doc.teamId),
			startTime: toDateString(doc.startTime),
			endTime: doc.endTime ? toDateString(doc.endTime) : null,
			status: doc.status,
			message: doc.message ?? null,
			statusCode: doc.statusCode ?? null,
			resolutionType: doc.resolutionType ?? null,
			resolvedBy: doc.resolvedBy ? toStringId(doc.resolvedBy) : null,
			resolvedByEmail: doc.resolvedByEmail ?? null,
			comment: doc.comment ?? null,
			createdAt: toDateString(doc.createdAt),
			updatedAt: toDateString(doc.updatedAt),
		};
	};

	private mapDocuments = (documents: IncidentDocument[]): Incident[] => {
		if (!documents) {
			return [];
		}
		if (Array.isArray(documents)) {
			return documents.map((doc) => this.toEntity(doc));
		}
		return [this.toEntity(documents)];
	};

	async create(incident: Partial<Incident>): Promise<Incident> {
		const newIncident = await IncidentModel.create(incident);
		return this.toEntity(newIncident);
	}

	findById = async (incidentId: string, teamId: string): Promise<Incident> => {
		const incident = await IncidentModel.findOne({
			_id: this.toObjectId(incidentId),
			teamId: this.toObjectId(teamId),
		});
		if (!incident) {
			throw new AppError(incidentErrors.notFound, { message: `Incident with id ${incidentId} not found`, service: SERVICE_NAME });
		}
		return this.toEntity(incident);
	};

	findActiveByIncidentId = async (incidentId: string, teamId: string): Promise<Incident | null> => {
		const incident = await IncidentModel.findOne({
			_id: this.toObjectId(incidentId),
			teamId: this.toObjectId(teamId),
			status: true,
		});
		if (!incident) {
			return null;
		}
		return this.toEntity(incident);
	};

	findActiveByMonitorId = async (monitorId: string, teamId: string): Promise<Incident | null> => {
		const incident = await IncidentModel.findOne({
			monitorId: this.toObjectId(monitorId),
			teamId: this.toObjectId(teamId),
			status: true,
		});
		if (!incident) {
			return null;
		}
		return this.toEntity(incident);
	};

	findByTeamId = async (
		teamId: string,
		startDate: Date | undefined,
		page: number,
		rowsPerPage: number,
		sortOrder?: string,
		status?: boolean,
		monitorId?: string,
		resolutionType?: string
	): Promise<Incident[]> => {
		const matchStage = this.buildMatchStage({ teamId, startDate, status, monitorId, resolutionType });
		const incidents = await IncidentModel.find(matchStage)
			.sort({ createdAt: sortOrder === "asc" ? 1 : -1 })
			.skip(page * rowsPerPage)
			.limit(rowsPerPage);
		return this.mapDocuments(incidents);
	};

	findByMonitorIdAndDate = async (monitorId: string, teamId: string, dateStart: Date, dateEnd: Date): Promise<Incident[]> => {
		const matchStage = {
			monitorId: this.toObjectId(monitorId),
			teamId: this.toObjectId(teamId),
			startTime: { $lt: dateEnd },
			$or: [{ endTime: null }, { endTime: { $gte: dateStart } }],
		};
		const incidents = await IncidentModel.find(matchStage).sort({ startTime: -1 });
		return this.mapDocuments(incidents);
	};

	updateById = async (incidentId: string, teamId: string, patch: Partial<Incident>) => {
		const updatedIncident = await IncidentModel.findOneAndUpdate(
			{ _id: this.toObjectId(incidentId), teamId: this.toObjectId(teamId) },
			{
				$set: {
					...patch,
				},
			},
			{ new: true, runValidators: true }
		);
		if (!updatedIncident) {
			throw new AppError(internalError, { message: `Failed to update incident with id ${incidentId}`, service: SERVICE_NAME });
		}
		return this.toEntity(updatedIncident);
	};

	countByTeamId = async (
		teamId: string,
		startDate: Date | undefined,
		status?: boolean,
		monitorId?: string,
		resolutionType?: string
	): Promise<number> => {
		const matchStage = this.buildMatchStage({ teamId, startDate, status, monitorId, resolutionType });
		return IncidentModel.countDocuments(matchStage);
	};

	countUnseenByTeamId = async (teamId: string, since: Date): Promise<number> => {
		const team = this.toObjectId(teamId);
		const [started, ended] = await Promise.all([
			IncidentModel.countDocuments({ teamId: team, startTime: { $gt: since } }),
			IncidentModel.countDocuments({ teamId: team, endTime: { $gt: since } }),
		]);
		return started + ended;
	};

	private findWithMonitorName = async (match: Record<string, unknown>, limit?: number): Promise<IncidentSummaryItem[]> => {
		const pipeline: PipelineStage[] = [{ $match: match }, { $sort: { createdAt: -1 } }];
		if (limit !== undefined) {
			pipeline.push({ $limit: limit });
		}
		pipeline.push(
			{
				$lookup: {
					from: "monitors",
					localField: "monitorId",
					foreignField: "_id",
					as: "monitor",
				},
			},
			{
				$project: {
					_id: 1,
					monitorId: 1,
					monitorName: { $arrayElemAt: ["$monitor.name", 0] },
					status: 1,
					startTime: 1,
					endTime: 1,
					resolutionType: 1,
					message: 1,
					statusCode: 1,
					createdAt: 1,
				},
			}
		);
		const incidents = await IncidentModel.aggregate(pipeline);
		return incidents.map((incident) => ({
			id: toStringId(incident._id),
			monitorId: toStringId(incident.monitorId),
			monitorName: incident.monitorName ?? null,
			status: incident.status,
			startTime: toDateString(incident.startTime),
			endTime: incident.endTime ? toDateString(incident.endTime) : null,
			resolutionType: incident.resolutionType ?? null,
			message: incident.message ?? null,
			statusCode: incident.statusCode ?? null,
			createdAt: toDateString(incident.createdAt),
		}));
	};

	findUnseenByTeamId = async (teamId: string, since: Date): Promise<IncidentSummaryItem[]> => {
		const match = {
			teamId: this.toObjectId(teamId),
			$or: [{ startTime: { $gt: since } }, { endTime: { $gt: since } }],
		};
		return await this.findWithMonitorName(match);
	};

	findSummaryByTeamId = async (teamId: string, limit: number): Promise<IncidentSummary> => {
		const matchStage = { teamId: this.toObjectId(teamId) };

		const counts = await IncidentModel.aggregate([
			{ $match: matchStage },
			{
				$group: {
					_id: "$status",
					count: { $sum: 1 },
					manualResolutions: {
						$sum: { $cond: [{ $eq: ["$resolutionType", "manual"] }, 1, 0] },
					},
					automaticResolutions: {
						$sum: { $cond: [{ $eq: ["$resolutionType", "automatic"] }, 1, 0] },
					},
				},
			},
		]);

		let total = 0;
		let active = 0;
		let manual = 0;
		let automatic = 0;

		counts.forEach((item) => {
			total += item.count;
			if (item._id === true) {
				active = item.count;
			}
			manual += item.manualResolutions;
			automatic += item.automaticResolutions;
		});

		const resolutionTimeResult = await IncidentModel.aggregate([
			{ $match: { ...matchStage, status: false, endTime: { $exists: true, $ne: null } } },
			{ $project: { resolutionTime: { $subtract: ["$endTime", "$startTime"] } } },
			{ $group: { _id: null, avgResolutionTime: { $avg: "$resolutionTime" } } },
		]);
		const avgResolutionTimeMs = resolutionTimeResult[0]?.avgResolutionTime || 0;
		const avgResolutionTimeHours = Math.round((avgResolutionTimeMs / MS_PER_HOUR || 0) * 100) / 100;

		const monitorResult = await IncidentModel.aggregate([
			{ $match: matchStage },
			{ $group: { _id: "$monitorId", count: { $sum: 1 } } },
			{ $sort: { count: -1 } },
			{ $limit: 1 },
			{
				$lookup: {
					from: "monitors",
					localField: "_id",
					foreignField: "_id",
					as: "monitor",
				},
			},
			{ $project: { monitorId: "$_id", count: 1, monitorName: { $arrayElemAt: ["$monitor.name", 0] } } },
		]);

		const latestIncidents = await this.findWithMonitorName(matchStage, limit);

		return {
			total,
			totalActive: active,
			totalManualResolutions: manual,
			totalAutomaticResolutions: automatic,
			avgResolutionTimeHours,
			topMonitor: monitorResult[0]
				? {
						monitorId: toStringId(monitorResult[0].monitorId),
						monitorName: monitorResult[0].monitorName ?? null,
						incidentCount: monitorResult[0].count,
					}
				: null,
			latestIncidents,
		};
	};

	deleteByMonitorId = async (monitorId: string, teamId: string) => {
		const result = await IncidentModel.deleteMany({
			monitorId: this.toObjectId(monitorId),
			teamId: this.toObjectId(teamId),
		});
		return result.deletedCount || 0;
	};

	deleteByMonitorIdsNotIn = async (monitorIds: string[]): Promise<number> => {
		const objectIds = this.toObjectIds(monitorIds);
		const result = await IncidentModel.deleteMany({ monitorId: { $nin: objectIds } });
		return result.deletedCount ?? 0;
	};
}
export default MongoIncidentsRepository;
