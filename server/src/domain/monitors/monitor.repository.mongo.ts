import { MonitorModel } from "@/domain/monitors/monitor.model.js";
import type { MonitorDocument, CheckSnapshotDocument } from "@/domain/monitors/monitor.model.js";
import type { CheckSnapshot } from "@/domain/checks/check.type.js";
import {
	DASHBOARD_DEFAULT_LIMIT,
	MonitorTypes,
	type DashboardByTeamIdResult,
	type DashboardMonitor,
	type Monitor,
	type MonitorHeader,
	type MonitorScheduleFields,
	type MonitorStatus,
	type MonitorsSummary,
	type MonitorStatusSummary,
	type MonitorTypeCount,
	type MonitorGroupSummary,
} from "@/domain/monitors/monitor.type.js";
import type { FilterQuery, PipelineStage } from "mongoose";
import { MongoBulkWriteError } from "mongodb";
import { AppError, internalError } from "@/utils/AppError.js";
import { escapeRegex } from "@/utils/escapeRegex.js";
import {
	IMonitorsRepository,
	TeamQueryConfig,
	SummaryConfig,
	RecentChecksMode,
	GroupSummaryConfig,
} from "@/domain/monitors/monitor.repository.interface.js";
import { toStringId, toDateString } from "@/utils/mongoMappers.js";
import { toCheckSnapshot } from "@/domain/checks/check.snapshot.js";
import { monitorErrors } from "@/domain/monitors/monitor.errors.js";
import { MongoRepository } from "@/db/db.mongo.repository.base.js";
import { GroupModel } from "@/domain/groups/group.model.js";

const SERVICE_NAME = "MonitorsRepository";

const slugTaken = (slug: string | undefined) =>
	new AppError(monitorErrors.heartbeatSlugTaken, {
		message: `Slug "${slug}" is already used by another heartbeat monitor`,
		service: SERVICE_NAME,
	});

const compareGroupSummaries = (a: MonitorGroupSummary, b: MonitorGroupSummary): number => {
	if (a.groupName === null) return 1;
	if (b.groupName === null) return -1;
	return a.groupName.localeCompare(b.groupName, undefined, { sensitivity: "base" }) || a.groupName.localeCompare(b.groupName);
};

const emptySummary: MonitorsSummary = {
	totalMonitors: 0,
	upMonitors: 0,
	downMonitors: 0,
	pausedMonitors: 0,
	initializingMonitors: 0,
	maintenanceMonitors: 0,
	breachedMonitors: 0,
};

type DashboardMonitorDocument = Pick<MonitorDocument, "_id" | "name" | "url" | "type" | "status"> & {
	uptimePercentage?: number;
	lastCheckTimestamp?: number;
};

type MonitorStatusSummaryDocument = Pick<MonitorDocument, "_id" | "name" | "type" | "status"> & {
	stats?: { uptimePercentage?: number; avgResponseTime?: number; lastResponseTime?: number; lastCheckTimestamp?: number };
};

class MongoMonitorsRepository extends MongoRepository implements IMonitorsRepository {
	static SERVICE_NAME = SERVICE_NAME;

	private isSlugConflict = (error: unknown): boolean =>
		this.isDuplicateKeyError(error) && "heartbeatSlug" in ((error as { keyPattern?: Record<string, unknown> }).keyPattern ?? {});

	create = async (monitor: Monitor, teamId: string, userId: string) => {
		try {
			const monitorModel = new MonitorModel({ ...monitor, teamId, userId });
			const saved = await monitorModel.save();
			return this.toEntity(saved);
		} catch (error) {
			if (this.isSlugConflict(error)) throw slugTaken(monitor.heartbeatSlug);
			throw error;
		}
	};

	createMonitors = async (monitors: Monitor[]): Promise<Monitor[]> => {
		if (!monitors.length) {
			return [];
		}
		const payload = monitors.map((monitor) => ({ ...monitor, notifications: undefined }));
		try {
			const inserted = await MonitorModel.insertMany(payload, { ordered: false });
			return this.mapDocuments(inserted);
		} catch (error: unknown) {
			if (error instanceof MongoBulkWriteError && "insertedDocs" in error && Array.isArray(error.insertedDocs) && error.insertedDocs.length > 0) {
				return this.mapDocuments(error.insertedDocs);
			}
			throw error;
		}
	};

	findById = async (monitorId: string, teamId: string): Promise<Monitor> => {
		const match: { _id: string; teamId: string } = { _id: monitorId, teamId };
		const monitor = await MonitorModel.findOne(match);
		if (!monitor) {
			throw new AppError(monitorErrors.notFound, { message: `Monitor with ID ${monitorId} not found`, service: SERVICE_NAME });
		}
		return this.toEntity(monitor);
	};

	findByIdLean = async (monitorId: string): Promise<Monitor | null> => {
		const monitor = await MonitorModel.findOne({ _id: monitorId }).select({ recentChecks: 0 });
		return monitor ? this.toEntity(monitor) : null;
	};

	findHeartbeatBySlug = async (teamId: string, slug: string): Promise<Monitor | null> => {
		const doc = await MonitorModel.findOne({ teamId, type: "heartbeat", heartbeatSlug: slug }).lean();
		return doc ? this.toEntity(doc) : null;
	};

	findExistingHeartbeatSlugs = async (teamId: string, slugs: string[]): Promise<string[]> => {
		if (!slugs.length) return [];
		const docs = await MonitorModel.find({ teamId, heartbeatSlug: { $in: slugs } }, { heartbeatSlug: 1 }).lean();
		return docs.map((doc) => doc.heartbeatSlug).filter((slug): slug is string => typeof slug === "string");
	};

	findAllForScheduling = async (): Promise<MonitorScheduleFields[]> => {
		const docs = await MonitorModel.find({}, { type: 1, isActive: 1, interval: 1, geoCheckEnabled: 1, geoCheckInterval: 1 }).lean();
		return docs.map((doc) => ({
			id: doc._id.toString(),
			type: doc.type,
			isActive: doc.isActive,
			interval: doc.interval,
			geoCheckEnabled: doc.geoCheckEnabled ?? false,
			geoCheckInterval: doc.geoCheckInterval ?? 300000,
		}));
	};

	private queryBuilder = (config: TeamQueryConfig, teamId: string): FilterQuery<MonitorDocument> => {
		const { filter, field = "name", type, tags, group } = config ?? {};

		const query: FilterQuery<MonitorDocument> = { teamId: this.toObjectId(teamId) };

		if (type !== undefined) {
			query.type = Array.isArray(type) ? { $in: type } : type;
		}

		if (tags !== undefined) {
			// Convert to ObjectIds: aggregation $match does no schema casting, so raw strings never match the ObjectId refs
			const tagIds = (Array.isArray(tags) ? tags : [tags]).map((tag) => this.toObjectId(tag));
			query.tags = { $in: tagIds };
		}

		if (group === "") {
			query.groupId = null;
		}

		if (group) {
			query.groupId = this.toObjectId(group);
		}

		if (filter !== undefined) {
			switch (field) {
				case "name": {
					const search = escapeRegex(filter);
					query.$or = [{ name: { $regex: search, $options: "i" } }, { url: { $regex: search, $options: "i" } }];
					break;
				}
				case "isActive":
					query.isActive = filter === "true";
					break;
				case "status":
					query.status = filter;
					break;
				case "type":
					query.type = filter;
					break;
				default:
					break;
			}
		}
		return query;
	};

	private uptimeStatsLookupStages: PipelineStage[] = [
		{ $lookup: { from: "monitorstats", localField: "_id", foreignField: "monitorId", as: "stats" } },
		{ $addFields: { uptimePercentage: { $arrayElemAt: ["$stats.uptimePercentage", 0] } } },
		{ $project: { stats: 0 } },
	];

	private pageOptions = (config: TeamQueryConfig) => {
		const { page = 0, rowsPerPage = 0, field = "createdAt", order = "desc" } = config ?? {};
		const direction: 1 | -1 = order === "asc" ? 1 : -1;
		const sort: Record<string, 1 | -1> = { [field]: direction };
		if (field !== "createdAt") {
			sort.createdAt = 1;
		}
		return { sort, skip: Math.max(page, 0) * rowsPerPage, limit: rowsPerPage };
	};

	findByTeamId = async (teamId: string, config: TeamQueryConfig, options?: { includeRecentChecks?: boolean }): Promise<Monitor[]> => {
		const query = this.queryBuilder(config, teamId);
		const { sort, skip, limit } = this.pageOptions(config);

		const cursor = MonitorModel.find(query).sort(sort).skip(skip).limit(limit);
		if (options?.includeRecentChecks === false) {
			cursor.select({ recentChecks: 0 });
		}
		const documents = await cursor;
		return this.mapDocuments(documents);
	};

	findByTeamIdWithStats = async (teamId: string, config: TeamQueryConfig): Promise<Monitor[]> => {
		const { sort, skip, limit } = this.pageOptions(config);
		const query = this.queryBuilder(config, teamId);

		const pipeline: PipelineStage[] = [
			{ $match: query },
			{ $sort: sort },
			...(limit ? [{ $skip: skip }, { $limit: limit }] : []),
			...this.uptimeStatsLookupStages,
		];

		const documents = await MonitorModel.aggregate(pipeline);
		return documents.map((doc) => this.toEntity(doc));
	};

	private recentChecksStages = (mode: RecentChecksMode = "all"): PipelineStage[] => {
		switch (mode) {
			case "none":
				return [{ $project: { recentChecks: 0 } }];
			case "latestHardware":
				return [
					{
						$set: {
							recentChecks: {
								$cond: [{ $eq: ["$type", "hardware"] }, { $slice: [{ $ifNull: ["$recentChecks", []] }, -1] }, []],
							},
						},
					},
				];
			case "all":
				return [];
		}
	};

	findByIds = async (monitorIds: string[], options?: { teamId?: string; recentChecks?: RecentChecksMode }): Promise<Monitor[]> => {
		if (!monitorIds.length) {
			return [];
		}

		const match: FilterQuery<MonitorDocument> = { _id: { $in: this.toObjectIds(monitorIds) } };
		if (options && "teamId" in options) {
			if (!options.teamId) return [];
			match.teamId = this.toObjectId(options.teamId);
		}
		const pipeline: PipelineStage[] = [{ $match: match }, ...this.recentChecksStages(options?.recentChecks), ...this.uptimeStatsLookupStages];
		const documents = await MonitorModel.aggregate(pipeline);
		return documents.map((doc) => this.toEntity(doc));
	};

	countByIdsAndTeamId = async (monitorIds: string[], teamId: string): Promise<number> => {
		return MonitorModel.countDocuments({ _id: { $in: this.toObjectIds(monitorIds) }, teamId: this.toObjectId(teamId) });
	};

	findMonitorCountByTeamIdAndType = async (teamId: string, config: TeamQueryConfig): Promise<number> => {
		const query = this.queryBuilder(config, teamId);
		const count = await MonitorModel.countDocuments(query);
		return count;
	};

	findMonitorCountByProxyId = async (proxyId: string): Promise<number> => {
		const count = await MonitorModel.countDocuments({ proxyId });
		return count;
	};

	findMonitorTypeCount = async (): Promise<MonitorTypeCount> => {
		const rows = await MonitorModel.aggregate<{ _id: string; count: number }>([{ $group: { _id: "$type", count: { $sum: 1 } } }]);
		const countsByType = new Map(rows.map(({ _id, count }) => [_id, count]));
		return MonitorTypes.map((type) => ({ type, count: countsByType.get(type) ?? 0 }));
	};

	updateById = async (
		monitorId: string,
		teamId: string,
		patch: Partial<Monitor>,
		options?: { unsetProxyId?: boolean; unsetDockerTls?: boolean; unsetSecret?: boolean }
	) => {
		const fields: Partial<Monitor> = { ...patch };
		const unset: Record<string, ""> = {};
		if (options?.unsetProxyId) {
			delete fields.proxyId;
			unset.proxyId = "";
		}
		if (options?.unsetDockerTls) {
			delete fields.dockerTlsCa;
			delete fields.dockerTlsCert;
			delete fields.dockerTlsKey;
			unset.dockerTlsCa = "";
			unset.dockerTlsCert = "";
			unset.dockerTlsKey = "";
		}

		if (options?.unsetSecret) {
			delete fields.secret;
			unset.secret = "";
		}

		const update = { $set: fields, $unset: unset };
		let updatedMonitor;
		try {
			updatedMonitor = await MonitorModel.findOneAndUpdate({ _id: monitorId, teamId }, update, { new: true, runValidators: true });
		} catch (error) {
			if (this.isSlugConflict(error)) throw slugTaken(patch.heartbeatSlug);
			throw error;
		}
		if (!updatedMonitor) {
			throw new AppError(internalError, { message: `Failed to update monitor with id ${monitorId}`, service: SERVICE_NAME });
		}
		return this.toEntity(updatedMonitor);
	};

	updateByIds = async (monitorIds: string[], teamId: string, updates: Partial<Monitor>, excludeStatuses?: MonitorStatus[]) => {
		const objectIds = this.toObjectIds(monitorIds);
		const filter: Record<string, unknown> = { _id: { $in: objectIds }, teamId };
		if (excludeStatuses && excludeStatuses.length > 0) {
			filter.status = { $nin: excludeStatuses };
		}
		const updated = await MonitorModel.updateMany(filter, { $set: updates }, { runValidators: true });
		return updated.modifiedCount;
	};

	updateStatusWindowAndChecks = async (
		monitorId: string,
		teamId: string,
		status: boolean,
		checkSnapshot: CheckSnapshot,
		windowSize: number,
		maxRecentChecks: number,
		statusPatch?: Partial<Monitor>
	): Promise<Monitor> => {
		const updatedMonitor = await MonitorModel.findOneAndUpdate(
			{ _id: monitorId, teamId },
			{
				$push: {
					statusWindow: { $each: [status], $slice: -windowSize },
					recentChecks: { $each: [checkSnapshot], $slice: -maxRecentChecks },
				},
				...(statusPatch && { $set: statusPatch }),
			},
			{ returnDocument: "after", projection: { recentChecks: 0 } }
		);

		if (!updatedMonitor) {
			throw new AppError(internalError, {
				message: `Failed to update status and checks for monitor with id ${monitorId}`,
				service: SERVICE_NAME,
			});
		}
		return this.toEntity(updatedMonitor);
	};

	togglePauseById = async (monitorId: string, teamId: string) => {
		const monitor = await MonitorModel.findOneAndUpdate(
			{ _id: monitorId, teamId },
			[
				{
					$set: {
						isActive: { $not: "$isActive" },
						status: {
							$cond: {
								if: { $eq: ["$status", "paused"] },
								then: "initializing",
								else: "paused",
							},
						},
					},
				},
			],
			{ new: true }
		);
		if (!monitor) {
			throw new AppError(monitorErrors.notFound, {
				message: `Monitor with ID ${monitorId} not found for the given team.`,
				service: SERVICE_NAME,
			});
		}
		return this.toEntity(monitor);
	};

	bulkTogglePause = async (monitorIds: string[], teamId: string, pause: boolean): Promise<Monitor[]> => {
		const objectIds = this.toObjectIds(monitorIds);
		const filter = {
			_id: { $in: objectIds },
			teamId: this.toObjectId(teamId),
			isActive: pause, // Only pause if active (true), only resume if inactive (false)
		};
		const nextStatus = pause ? "paused" : "initializing";

		const eligible = await MonitorModel.find(filter);
		if (eligible.length === 0) return [];

		const now = new Date();
		await MonitorModel.updateMany(
			{ _id: { $in: eligible.map((doc) => doc._id) } },
			{ $set: { isActive: !pause, status: nextStatus, updatedAt: now } },
			{ timestamps: false }
		);

		eligible.forEach((doc) => {
			doc.isActive = !pause;
			doc.status = nextStatus;
			doc.updatedAt = now;
		});

		return this.mapDocuments(eligible);
	};

	deleteById = async (monitorId: string, teamId: string) => {
		const deletedMonitor = await MonitorModel.findOneAndDelete({ _id: monitorId, teamId });

		if (!deletedMonitor) {
			throw new AppError(monitorErrors.notFound, {
				message: `Monitor with ID ${monitorId} not found for the given team.`,
				service: SERVICE_NAME,
			});
		}

		return this.toEntity(deletedMonitor);
	};

	deleteByIds = async (monitorIds: string[], teamId: string): Promise<Monitor[]> => {
		const monitors = await MonitorModel.find({ _id: { $in: this.toObjectIds(monitorIds) }, teamId: this.toObjectId(teamId) });
		if (monitors.length === 0) return [];

		await MonitorModel.deleteMany({ _id: { $in: monitors.map((doc) => doc._id) } });
		return this.mapDocuments(monitors);
	};

	deleteByTeamId = async (teamId: string) => {
		const monitors = await MonitorModel.find({ teamId });
		const { deletedCount } = await MonitorModel.deleteMany({ teamId });

		return { monitors: this.mapDocuments(monitors), deletedCount };
	};

	findSecretById = async (monitorId: string): Promise<string | null> => {
		const doc = await MonitorModel.findOne({ _id: monitorId }, { secret: 1 }).lean();
		return doc?.secret ?? null;
	};

	findSecretsByTeamId = async (teamId: string): Promise<{ id: string; secret: string }[]> => {
		const docs = await MonitorModel.find({ teamId, secretSet: true }, { secret: 1 }).lean();
		return docs.flatMap((doc) => (doc.secret ? [{ id: doc._id.toString(), secret: doc.secret }] : []));
	};

	findHeadersById = async (monitorId: string): Promise<MonitorHeader[]> => {
		const doc = await MonitorModel.findOne({ _id: monitorId }, { headers: 1 }).lean();
		return (doc?.headers ?? []).map(({ key, value }) => ({ key, value }));
	};

	findHeadersByTeamId = async (teamId: string): Promise<{ id: string; headers: MonitorHeader[] }[]> => {
		const docs = await MonitorModel.find({ teamId, "headerKeys.0": { $exists: true } }, { headers: 1 }).lean();
		return docs.map((doc) => ({ id: doc._id.toString(), headers: (doc.headers ?? []).map(({ key, value }) => ({ key, value })) }));
	};

	findDockerTlsKeyById = async (monitorId: string): Promise<string | null> => {
		const doc = await MonitorModel.findOne({ _id: monitorId }, { dockerTlsKey: 1 }).lean();
		return doc?.dockerTlsKey ?? null;
	};

	findAllDockerTlsKeys = async (): Promise<{ id: string; dockerTlsKey: string }[]> => {
		const docs = await MonitorModel.find({ dockerTlsKeySet: true }, { dockerTlsKey: 1 }).lean();
		return docs.flatMap((doc) => (doc.dockerTlsKey ? [{ id: doc._id.toString(), dockerTlsKey: doc.dockerTlsKey }] : []));
	};

	findDockerTlsKeysByTeamId = async (teamId: string): Promise<{ id: string; dockerTlsKey: string }[]> => {
		const docs = await MonitorModel.find({ teamId, dockerTlsKeySet: true }, { dockerTlsKey: 1 }).lean();
		return docs.flatMap((doc) => (doc.dockerTlsKey ? [{ id: doc._id.toString(), dockerTlsKey: doc.dockerTlsKey }] : []));
	};

	updateDockerTlsKey = async (monitorId: string, dockerTlsKey: string): Promise<void> => {
		await MonitorModel.updateOne({ _id: monitorId }, { $set: { dockerTlsKey } });
	};

	private summaryCounts = {
		totalMonitors: { $sum: 1 },
		upMonitors: {
			$sum: {
				$cond: [{ $eq: ["$status", "up"] }, 1, 0],
			},
		},
		downMonitors: {
			$sum: {
				$cond: [{ $eq: ["$status", "down"] }, 1, 0],
			},
		},
		pausedMonitors: {
			$sum: {
				$cond: [{ $eq: ["$status", "paused"] }, 1, 0],
			},
		},
		initializingMonitors: {
			$sum: {
				$cond: [{ $eq: ["$status", "initializing"] }, 1, 0],
			},
		},
		maintenanceMonitors: {
			$sum: {
				$cond: [{ $eq: ["$status", "maintenance"] }, 1, 0],
			},
		},
		breachedMonitors: {
			$sum: {
				$cond: [{ $eq: ["$status", "breached"] }, 1, 0],
			},
		},
	};

	private summaryStages: PipelineStage.FacetPipelineStage[] = [
		{
			$group: {
				_id: null,
				...this.summaryCounts,
			},
		},
		{ $project: { _id: 0 } },
	];

	findMonitorsSummaryByTeamId = async (teamId: string, config: SummaryConfig): Promise<MonitorsSummary> => {
		const match = this.queryBuilder(config, teamId);
		const pipeline: PipelineStage[] = [{ $match: match }, ...this.summaryStages];

		const [summary] = await MonitorModel.aggregate(pipeline);
		return summary ?? emptySummary;
	};

	findGroupSummariesByTeamId = async (teamId: string, config: GroupSummaryConfig): Promise<MonitorGroupSummary[]> => {
		const match = this.queryBuilder(config, teamId);
		const pipeline: PipelineStage[] = [
			{ $match: match },
			{ $group: { _id: "$groupId", ...this.summaryCounts } },
			{ $lookup: { from: GroupModel.collection.name, localField: "_id", foreignField: "_id", as: "groupRecord" } },
			{ $addFields: { groupId: { $toString: "$_id" }, groupName: { $ifNull: [{ $first: "$groupRecord.name" }, null] } } },
			{ $project: { _id: 0, groupRecord: 0 } },
		];
		const summaries = await MonitorModel.aggregate<MonitorGroupSummary>(pipeline);
		return summaries.sort(compareGroupSummaries);
	};

	removeGroupFromMonitors = async (groupId: string, teamId: string): Promise<number> => {
		const result = await MonitorModel.updateMany({ teamId: this.toObjectId(teamId), groupId: this.toObjectId(groupId) }, { $set: { groupId: null } });
		return result.modifiedCount;
	};

	private dashboardStatsLookupStages: PipelineStage.FacetPipelineStage[] = [
		{ $lookup: { from: "monitorstats", localField: "_id", foreignField: "monitorId", as: "stats" } },
		{
			$addFields: {
				uptimePercentage: { $arrayElemAt: ["$stats.uptimePercentage", 0] },
				lastCheckTimestamp: { $arrayElemAt: ["$stats.lastCheckTimestamp", 0] },
			},
		},
		{ $project: { stats: 0 } },
	];

	findDashboardByTeamId = async (teamId: string, config: Pick<TeamQueryConfig, "limit" | "order"> = {}): Promise<DashboardByTeamIdResult> => {
		const { limit = DASHBOARD_DEFAULT_LIMIT, order = "asc" } = config;
		const direction: 1 | -1 = order === "asc" ? 1 : -1;

		const pipeline: PipelineStage[] = [
			{ $match: { teamId: this.toObjectId(teamId) } },
			{ $project: { name: 1, url: 1, type: 1, status: 1 } },
			{
				$facet: {
					summary: this.summaryStages,
					byType: [
						{ $group: { _id: "$type", count: { $sum: 1 } } },
						{ $sort: { count: -1, _id: 1 } },
						{ $project: { _id: 0, type: "$_id", count: 1 } },
					],
					down: [{ $match: { status: "down" } }, { $sort: { name: 1 } }, { $limit: limit }, ...this.dashboardStatsLookupStages],
					uptime: [
						{ $match: { status: { $nin: ["paused", "initializing"] } } },
						...this.dashboardStatsLookupStages,
						{ $match: { uptimePercentage: { $ne: null } } },
						{ $sort: { uptimePercentage: direction, name: 1 } },
						{ $limit: limit },
					],
				},
			},
		];

		const [result] = await MonitorModel.aggregate(pipeline);
		return {
			summary: result.summary[0] ?? emptySummary,
			byType: result.byType,
			down: result.down.map(this.toDashboardMonitor),
			uptime: result.uptime.map(this.toDashboardMonitor),
		};
	};

	private toDashboardMonitor = (doc: DashboardMonitorDocument): DashboardMonitor => ({
		id: toStringId(doc._id),
		name: doc.name,
		url: doc.url,
		type: doc.type,
		status: doc.status ?? "initializing",
		uptimePercentage: doc.uptimePercentage ?? undefined,
		lastCheckTimestamp: doc.lastCheckTimestamp ?? undefined,
	});

	findStatusSummariesByTeamId = async (teamId: string): Promise<MonitorStatusSummary[]> => {
		const documents = await MonitorModel.aggregate<MonitorStatusSummaryDocument>([
			{ $match: { teamId: this.toObjectId(teamId) } },
			{ $sort: { name: 1, _id: 1 } },
			{ $lookup: { from: "monitorstats", localField: "_id", foreignField: "monitorId", as: "stats" } },
			{ $project: { name: 1, type: 1, status: 1, stats: { $arrayElemAt: ["$stats", 0] } } },
		]);
		return documents.map(this.toMonitorStatusSummary);
	};

	private toMonitorStatusSummary = (doc: MonitorStatusSummaryDocument): MonitorStatusSummary => ({
		id: toStringId(doc._id),
		name: doc.name,
		type: doc.type,
		status: doc.status ?? "initializing",
		uptimePercentage: doc.stats?.uptimePercentage ?? undefined,
		avgResponseTime: doc.stats?.avgResponseTime ?? undefined,
		lastResponseTime: doc.stats?.lastResponseTime ?? undefined,
		lastCheckTimestamp: doc.stats?.lastCheckTimestamp ?? undefined,
	});

	removeNotificationFromMonitors = async (notificationId: string, teamId: string): Promise<void> => {
		await MonitorModel.updateMany({ teamId: this.toObjectId(teamId), notifications: notificationId }, { $pull: { notifications: notificationId } });
	};

	removeTagFromMonitors = async (tagId: string, teamId: string): Promise<void> => {
		await MonitorModel.updateMany({ teamId: this.toObjectId(teamId), tags: tagId }, { $pull: { tags: tagId } });
	};

	updateNotifications = async (
		teamId: string,
		monitorIds: string[],
		notificationIds: string[],
		action: "add" | "remove" | "set"
	): Promise<number> => {
		let objectIds;
		let notificationObjectIds;
		try {
			objectIds = this.toObjectIds(monitorIds);
			notificationObjectIds = this.toObjectIds(notificationIds);
		} catch {
			throw new AppError(monitorErrors.invalidNotificationIds, { service: SERVICE_NAME });
		}
		const filter = { _id: { $in: objectIds }, teamId: this.toObjectId(teamId) };

		let update;
		switch (action) {
			case "add":
				update = { $addToSet: { notifications: { $each: notificationObjectIds } } };
				break;
			case "remove":
				update = { $pull: { notifications: { $in: notificationObjectIds } } };
				break;
			case "set":
				update = { $set: { notifications: notificationObjectIds } };
				break;
			default:
				throw new AppError(internalError, { message: `Invalid action: ${action}`, service: SERVICE_NAME });
		}

		const result = await MonitorModel.updateMany(filter, update);
		return result.modifiedCount;
	};

	private mapDocuments = (documents: MonitorDocument[]): Monitor[] => {
		if (!documents?.length) {
			return [];
		}
		return documents.map((doc) => this.toEntity(doc));
	};

	private toEntity = (doc: MonitorDocument): Monitor => {
		const notificationIds = (doc.notifications ?? []).map((notification) => toStringId(notification));
		const tagIds = (doc.tags ?? []).map((tag) => toStringId(tag));
		return {
			id: toStringId(doc._id),
			userId: toStringId(doc.userId),
			teamId: toStringId(doc.teamId),
			name: doc.name,
			description: doc.description ?? undefined,
			method: doc.method ?? "GET",
			status: doc.status ?? "initializing",
			statusWindow: doc.statusWindow ?? [],
			statusWindowSize: doc.statusWindowSize,
			statusWindowThreshold: doc.statusWindowThreshold,
			type: doc.type,
			ignoreTlsErrors: doc.ignoreTlsErrors,
			proxyMode: doc.proxyMode ?? "inherit",
			proxyId: doc.proxyId ? toStringId(doc.proxyId) : undefined,
			useAdvancedMatching: doc.useAdvancedMatching ?? false,
			jsonPath: doc.jsonPath ?? undefined,
			expectedValue: doc.expectedValue ?? undefined,
			matchMethod: doc.matchMethod ?? undefined,
			url: doc.url,
			port: doc.port ?? undefined,
			isActive: doc.isActive,
			interval: doc.interval,
			uptimePercentage: doc.uptimePercentage ?? undefined,
			notifications: notificationIds,
			tags: tagIds,
			customUpCodes: doc.customUpCodes ?? [],
			secretSet: doc.secretSet ?? false,
			headerKeys: doc.headerKeys ?? [],
			heartbeatSlug: doc.heartbeatSlug ?? undefined,
			cpuAlertThreshold: doc.cpuAlertThreshold,
			cpuAlertCounter: doc.cpuAlertCounter,
			memoryAlertThreshold: doc.memoryAlertThreshold,
			memoryAlertCounter: doc.memoryAlertCounter,
			diskAlertThreshold: doc.diskAlertThreshold,
			diskAlertCounter: doc.diskAlertCounter,
			tempAlertThreshold: doc.tempAlertThreshold,
			tempAlertCounter: doc.tempAlertCounter,
			selectedDisks: doc.selectedDisks ?? [],
			gameId: doc.gameId ?? undefined,
			grpcServiceName: doc.grpcServiceName ?? undefined,
			strategy: doc.strategy ?? undefined,
			groupId: doc.groupId ? toStringId(doc.groupId) : null,
			recentChecks: (doc.recentChecks ?? []).map((check: CheckSnapshotDocument) => toCheckSnapshot(check)),
			geoCheckEnabled: doc.geoCheckEnabled ?? false,
			geoCheckLocations: doc.geoCheckLocations ?? [],
			geoCheckInterval: doc.geoCheckInterval ?? 300000,
			dockerLogsEnabled: doc.dockerLogsEnabled ?? false,
			dockerAlertOnStopped: doc.dockerAlertOnStopped ?? false,
			dockerAlertOnUnhealthy: doc.dockerAlertOnUnhealthy ?? false,
			dockerTlsEnabled: doc.dockerTlsEnabled ?? true,
			dockerTlsCa: doc.dockerTlsCa ?? undefined,
			dockerTlsCert: doc.dockerTlsCert ?? undefined,
			dockerTlsKeySet: doc.dockerTlsKeySet ?? false,
			dnsServer: doc.dnsServer ?? undefined,
			dnsRecordType: doc.dnsRecordType ?? undefined,
			createdAt: toDateString(doc.createdAt),
			updatedAt: toDateString(doc.updatedAt),
			lastEvaluatedAt: doc.lastEvaluatedAt,
		};
	};

	deleteByTeamIdsNotIn = async (teamIds: string[]): Promise<number> => {
		const objectIds = this.toObjectIds(teamIds);
		const result = await MonitorModel.deleteMany({ teamId: { $nin: objectIds } });
		return result.deletedCount ?? 0;
	};

	findAllMonitorIds = async (): Promise<string[]> => {
		const monitors = await MonitorModel.find({}, { _id: 1 }).lean();
		return monitors.map((doc) => doc._id.toString());
	};
}

export default MongoMonitorsRepository;
