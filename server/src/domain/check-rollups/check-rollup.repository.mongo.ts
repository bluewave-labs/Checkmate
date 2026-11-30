import mongoose from "mongoose";
import { CheckModel } from "@/domain/checks/check.model.js";
import { CheckRollupModel } from "@/domain/check-rollups/check-rollup.model.js";
import {
	buildCoreRollupStages,
	buildDailyStatusReadStages,
	buildRollupMergeStage,
	buildUptimeReadStages,
} from "@/domain/check-rollups/check-rollup.pipeline.js";
import {
	buildHardwareDisksReadStages,
	buildHardwareDisksRollupStages,
	buildHardwareInterfacesRollupStages,
	buildHardwareInterfacesReadStages,
	buildHardwareLevelsReadStages,
	buildHardwareLevelsRollupStages,
	buildHardwareRaidRollupStages,
	buildHardwareRaidReadStages,
	buildHardwareRollupMergeStage,
} from "@/domain/check-rollups/check-rollup.hardware.pipeline.js";
import type { ICheckRollupsRepository } from "@/domain/check-rollups/check-rollup.repository.interface.js";
import {
	ROLLUP_BUCKET_MINUTES,
	ROLLUP_DAILY_BUCKET_MINUTES,
	ROLLUP_RAW_TAIL_HOURS,
	RollupBucketMinutes,
	floorToRollupBucket,
	type HardwareMonitorInterval,
	type UptimeRollupBucket,
} from "@/domain/check-rollups/check-rollup.type.js";
import {
	hardwareChecksFilter,
	toHardwareBuckets,
	toHardwareCheckCounts,
	toHardwareDisks,
	toHardwareInterfaces,
	toHardwareLatest,
	toHardwareRaid,
	type HardwareDiskRow,
	type HardwareInterfaceRow,
	type HardwareLevelsFacet,
	type HardwareRaidRow,
} from "@/domain/checks/check.hardware.pipeline.js";
import {
	buildCoreCompactionStages,
	buildHardwareDisksCompactionStages,
	buildHardwareInterfacesCompactionStages,
	buildHardwareLevelsCompactionStages,
	buildHardwareRaidCompactionStages,
	dayOfFineRows,
} from "@/domain/check-rollups/check-rollup.compaction.pipeline.js";
import type { CheckDocument } from "@/domain/checks/check.model.js";
import type { DailyCheckBucket, HardwareMetrics, UptimeChecksResult } from "@/domain/checks/check.type.js";
import type { UptimeDetailsSupportedType } from "@/domain/monitors/monitor.type.js";
import type { DateRange } from "@/types/query.js";
import { getDateForRange, getDateFormat } from "@/utils/dataUtils.js";
import { MS_PER_HOUR, MS_PER_DAY } from "@/utils/time.js";

const SERVICE_NAME = "CheckRollupsRepository";
const RAW_TAIL_MS = ROLLUP_RAW_TAIL_HOURS * MS_PER_HOUR;
const ratio = (sum: number, count: number): number => (count > 0 ? sum / count : 0);
class MongoCheckRollupsRepository implements ICheckRollupsRepository {
	static SERVICE_NAME = SERVICE_NAME;

	rollUp = async (from: Date, to: Date, hardwareIntervals: HardwareMonitorInterval[] = []): Promise<void> => {
		await CheckModel.aggregate([...buildCoreRollupStages(from, to), buildRollupMergeStage(CheckRollupModel.collection.collectionName)]);
		await this.rollUpHardware(from, to, hardwareIntervals);
	};

	rollUpHardware = async (from: Date, to: Date, hardwareIntervals: HardwareMonitorInterval[] = []): Promise<void> => {
		const collectionName = CheckRollupModel.collection.collectionName;
		await CheckModel.aggregate([...buildHardwareLevelsRollupStages(from, to), buildHardwareRollupMergeStage(collectionName)]);
		await CheckModel.aggregate([...buildHardwareRaidRollupStages(from, to), buildHardwareRollupMergeStage(collectionName)]);
		if (hardwareIntervals.length === 0) {
			return;
		}
		await CheckModel.aggregate([...buildHardwareDisksRollupStages(from, to, hardwareIntervals), buildHardwareRollupMergeStage(collectionName)]);
		await CheckModel.aggregate([...buildHardwareInterfacesRollupStages(from, to, hardwareIntervals), buildHardwareRollupMergeStage(collectionName)]);
	};

	compactDay = async (dayStart: Date): Promise<void> => {
		const dayEnd = new Date(dayStart.getTime() + MS_PER_DAY);
		const collectionName = CheckRollupModel.collection.collectionName;
		await CheckRollupModel.aggregate(buildCoreCompactionStages(dayStart, dayEnd, collectionName));
		await CheckRollupModel.aggregate(buildHardwareLevelsCompactionStages(dayStart, dayEnd, collectionName));
		await CheckRollupModel.aggregate(buildHardwareDisksCompactionStages(dayStart, dayEnd, collectionName));
		await CheckRollupModel.aggregate(buildHardwareInterfacesCompactionStages(dayStart, dayEnd, collectionName));
		await CheckRollupModel.aggregate(buildHardwareRaidCompactionStages(dayStart, dayEnd, collectionName));
		await CheckRollupModel.deleteMany(dayOfFineRows(dayStart, dayEnd));
	};

	findOldestBucketStart = async (): Promise<Date | null> => {
		const oldest = await CheckRollupModel.findOne({ bucketMinutes: ROLLUP_BUCKET_MINUTES })
			.sort({ bucketStart: 1 })
			.select({ bucketStart: 1 })
			.lean();
		return oldest?.bucketStart ?? null;
	};

	findCompactedThrough = async (): Promise<Date | null> => {
		const newest = await CheckRollupModel.findOne({ bucketMinutes: ROLLUP_DAILY_BUCKET_MINUTES })
			.sort({ bucketStart: -1 })
			.select({ bucketStart: 1 })
			.lean();
		if (!newest) return null;
		return new Date(newest.bucketStart.getTime() + MS_PER_DAY);
	};

	findLatestBucketStart = async (): Promise<Date | null> => {
		const latest = await CheckRollupModel.findOne({ bucketMinutes: ROLLUP_BUCKET_MINUTES })
			.sort({ bucketStart: -1 })
			.select({ bucketStart: 1 })
			.lean();
		return latest?.bucketStart ?? null;
	};

	findUptimeDateRange = async (monitorId: string, monitorType: UptimeDetailsSupportedType, dateRange: DateRange): Promise<UptimeChecksResult> => {
		const now = new Date();
		const from = floorToRollupBucket(getDateForRange(dateRange).getTime());
		const rawFrom = Math.max(from, floorToRollupBucket(now.getTime()) - RAW_TAIL_MS);
		const buckets = await CheckRollupModel.aggregate<UptimeRollupBucket>(
			buildUptimeReadStages({
				monitorId: new mongoose.Types.ObjectId(monitorId),
				from: new Date(from),
				rawFrom: new Date(rawFrom),
				now,
				dateFormat: getDateFormat(dateRange),
				checksCollectionName: CheckModel.collection.collectionName,
			})
		);
		return this.toUptimeChecksResult(monitorType, buckets);
	};

	findHardwareMetrics = async (monitorId: string, dateRange: DateRange, intervalMs: number): Promise<HardwareMetrics> => {
		const now = new Date();
		const monitorObjectId = new mongoose.Types.ObjectId(monitorId);
		const from = floorToRollupBucket(getDateForRange(dateRange).getTime());
		const rawFrom = Math.max(from, floorToRollupBucket(now.getTime()) - RAW_TAIL_MS);

		const window = {
			monitorId: monitorObjectId,
			from: new Date(from),
			rawFrom: new Date(rawFrom),
			now,
			dateFormat: getDateFormat(dateRange),
			checksCollectionName: CheckModel.collection.collectionName,
		};

		const [facets, diskRows, interfaceRows, raidRows, latest] = await Promise.all([
			CheckRollupModel.aggregate<HardwareLevelsFacet>(buildHardwareLevelsReadStages(window)),
			CheckRollupModel.aggregate<HardwareDiskRow>(buildHardwareDisksReadStages(window, intervalMs)),
			CheckRollupModel.aggregate<HardwareInterfaceRow>(buildHardwareInterfacesReadStages(window, intervalMs)),
			CheckRollupModel.aggregate<HardwareRaidRow>(buildHardwareRaidReadStages(window)),
			CheckModel.findOne({ ...hardwareChecksFilter(monitorObjectId), status: true })
				.sort({ createdAt: -1 })
				.lean<CheckDocument>(),
		]);
		const facet = facets[0];

		return {
			checks: toHardwareCheckCounts(facet),
			latest: toHardwareLatest(latest),
			buckets: toHardwareBuckets(facet),
			disks: toHardwareDisks(diskRows, latest),
			interfaces: toHardwareInterfaces(interfaceRows, latest),
			raid: toHardwareRaid(raidRows, latest),
		};
	};

	getDailyStatusBuckets = async (monitorIds: string[], days: number, timezone: string): Promise<DailyCheckBucket[]> => {
		const now = new Date();
		const from = floorToRollupBucket(now.getTime() - days * MS_PER_DAY);
		const rawFrom = Math.max(from, floorToRollupBucket(now.getTime()) - RAW_TAIL_MS);
		return CheckRollupModel.aggregate<DailyCheckBucket>(
			buildDailyStatusReadStages({
				monitorIds: monitorIds.map((id) => new mongoose.Types.ObjectId(id)),
				from: new Date(from),
				rawFrom: new Date(rawFrom),
				now,
				timezone,
				checksCollectionName: CheckModel.collection.collectionName,
			})
		);
	};

	deleteByMonitorId = async (monitorId: string): Promise<number> => {
		const result = await CheckRollupModel.deleteMany({ monitorId: new mongoose.Types.ObjectId(monitorId) });
		return result.deletedCount ?? 0;
	};

	deleteByTeamId = async (teamId: string): Promise<number> => {
		const result = await CheckRollupModel.deleteMany({ teamId: new mongoose.Types.ObjectId(teamId) });
		return result.deletedCount ?? 0;
	};

	deleteByMonitorIdsNotIn = async (monitorIds: string[]): Promise<number> => {
		const objectIds = monitorIds.map((id) => new mongoose.Types.ObjectId(id));
		const result = await CheckRollupModel.deleteMany({ monitorId: { $nin: objectIds } });
		return result.deletedCount ?? 0;
	};

	deleteOlderThan = async (cutoff: Date): Promise<number> => {
		const result = await CheckRollupModel.deleteMany({ bucketMinutes: { $in: RollupBucketMinutes }, bucketStart: { $lt: cutoff } });
		return result.deletedCount ?? 0;
	};

	private toUptimeChecksResult = (monitorType: UptimeDetailsSupportedType, buckets: UptimeRollupBucket[]): UptimeChecksResult => {
		const counted = buckets.filter((bucket) => bucket.totalChecks > 0);
		const totalChecks = counted.reduce((sum, bucket) => sum + bucket.totalChecks, 0);
		const upChecks = counted.reduce((sum, bucket) => sum + bucket.upChecks, 0);
		const responseTimeSum = counted.reduce((sum, bucket) => sum + bucket.responseTimeSum, 0);
		const responseTimeCount = counted.reduce((sum, bucket) => sum + bucket.responseTimeCount, 0);

		return {
			monitorType,
			groupedChecks: counted.map((bucket) => ({
				bucketDate: bucket._id,
				totalChecks: bucket.totalChecks,
				avgResponseTime: ratio(bucket.responseTimeSum, bucket.responseTimeCount),
				avgDns: ratio(bucket.dnsSum, bucket.totalChecks),
				avgTcp: ratio(bucket.tcpSum, bucket.totalChecks),
				avgTls: ratio(bucket.tlsSum, bucket.totalChecks),
				avgRequest: ratio(bucket.requestSum, bucket.totalChecks),
				avgFirstByte: ratio(bucket.firstByteSum, bucket.totalChecks),
				avgDownload: ratio(bucket.downloadSum, bucket.totalChecks),
			})),
			groupedUpChecks: counted
				.filter((bucket) => bucket.upChecks > 0)
				.map((bucket) => ({
					bucketDate: bucket._id,
					totalChecks: bucket.upChecks,
					avgResponseTime: ratio(bucket.upResponseTimeSum, bucket.upResponseTimeCount),
				})),
			groupedDownChecks: counted
				.filter((bucket) => bucket.downChecks > 0)
				.map((bucket) => ({
					bucketDate: bucket._id,
					totalChecks: bucket.downChecks,
					avgResponseTime: ratio(bucket.downResponseTimeSum, bucket.downResponseTimeCount),
				})),
			uptimePercentage: ratio(upChecks, totalChecks),
			avgResponseTime: ratio(responseTimeSum, responseTimeCount),
		};
	};
}

export default MongoCheckRollupsRepository;
