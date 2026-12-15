import { CheckModel } from "@/domain/checks/check.model.js";
import { CheckRollupModel } from "@/domain/check-rollups/check-rollup.model.js";
import {
	buildCoreRollupStages,
	buildRollupMergeStage,
	buildUptimeReadStages,
	type RollupReadWindow,
} from "@/domain/check-rollups/check-rollup.pipeline.js";
import { buildGeoReadStages, buildGeoRollupMergeStage, buildGeoRollupStages } from "@/domain/check-rollups/check-rollup.geo.pipeline.js";
import { GeoCheckModel } from "@/domain/geo-checks/geo-check.model.js";
import type { GeoContinent, GroupedGeoCheck } from "@/domain/geo-checks/geo-check.type.js";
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
import {
	buildPageSpeedReadStages,
	buildPageSpeedRollupMergeStage,
	buildPageSpeedRollupStages,
} from "@/domain/check-rollups/check-rollup.pagespeed.pipeline.js";
import {
	buildDockerContainerReadStages,
	buildDockerContainersRollupStages,
	buildDockerHostReadStages,
	buildDockerHostRollupStages,
	buildDockerRollupMergeStage,
} from "@/domain/check-rollups/check-rollup.docker.pipeline.js";
import type { ICheckRollupsRepository } from "@/domain/check-rollups/check-rollup.repository.interface.js";
import {
	ROLLUP_RAW_TAIL_HOURS,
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
import type { CheckDocument } from "@/domain/checks/check.model.js";
import { getDockerContainerLatestCheck, getDockerLatestCheck } from "@/domain/checks/check.docker.aggregation.js";
import type {
	DockerChecksResult,
	DockerContainerStats,
	DockerContainerStatsBucket,
	DockerStatsBucket,
	HardwareMetrics,
	PageSpeedChecksResult,
	PageSpeedGroupedCheck,
	UptimeChecksResult,
} from "@/domain/checks/check.type.js";
import type { UptimeDetailsSupportedType } from "@/domain/monitors/monitor.type.js";
import type { DateRange } from "@/types/query.js";
import { getDateForRange, getDateFormat } from "@/utils/dataUtils.js";
import { toDateString } from "@/utils/mongoMappers.js";
import { MS_PER_HOUR } from "@/utils/time.js";
import { MongoRepository } from "@/db/db.mongo.repository.base.js";

const SERVICE_NAME = "CheckRollupsRepository";
const RAW_TAIL_MS = ROLLUP_RAW_TAIL_HOURS * MS_PER_HOUR;
const ratio = (sum: number, count: number): number => (count > 0 ? sum / count : 0);
class MongoCheckRollupsRepository extends MongoRepository implements ICheckRollupsRepository {
	static SERVICE_NAME = SERVICE_NAME;

	rollUp = async (from: Date, to: Date, hardwareIntervals: HardwareMonitorInterval[] = []): Promise<void> => {
		const collectionName = CheckRollupModel.collection.collectionName;
		// Core rollup
		await CheckModel.aggregate([...buildCoreRollupStages(from, to), buildRollupMergeStage(collectionName)]);
		// Rollup blocks
		await this.rollUpHardware(from, to, hardwareIntervals);
		await CheckModel.aggregate([...buildPageSpeedRollupStages(from, to), buildPageSpeedRollupMergeStage(collectionName)]);
		await CheckModel.aggregate([...buildDockerHostRollupStages(from, to), buildDockerRollupMergeStage(collectionName)]);
		await CheckModel.aggregate([...buildDockerContainersRollupStages(from, to), buildDockerRollupMergeStage(collectionName)]);
		await GeoCheckModel.aggregate([...buildGeoRollupStages(from, to), buildGeoRollupMergeStage(collectionName)]);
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

	findLatestBucketStart = async (): Promise<Date | null> => {
		const latest = await CheckRollupModel.findOne().sort({ bucketStart: -1 }).select({ bucketStart: 1 }).lean();
		return latest?.bucketStart ?? null;
	};

	private toReadWindow = (monitorId: string, dateRange: DateRange): RollupReadWindow => {
		const now = new Date();
		const from = floorToRollupBucket(getDateForRange(dateRange).getTime());
		const rawFrom = Math.max(from, floorToRollupBucket(now.getTime() - RAW_TAIL_MS));

		return {
			monitorId: this.toObjectId(monitorId),
			from: new Date(from),
			rawFrom: new Date(rawFrom),
			now,
			dateFormat: getDateFormat(dateRange),
			checksCollectionName: CheckModel.collection.collectionName,
		};
	};

	findUptimeDateRange = async (monitorId: string, monitorType: UptimeDetailsSupportedType, dateRange: DateRange): Promise<UptimeChecksResult> => {
		const buckets = await CheckRollupModel.aggregate<UptimeRollupBucket>(buildUptimeReadStages(this.toReadWindow(monitorId, dateRange)));
		return this.toUptimeChecksResult(monitorType, buckets);
	};

	findGeoDateRange = async (monitorId: string, dateRange: DateRange, continents?: GeoContinent[]): Promise<GroupedGeoCheck[]> => {
		return CheckRollupModel.aggregate<GroupedGeoCheck>(
			buildGeoReadStages(this.toReadWindow(monitorId, dateRange), GeoCheckModel.collection.collectionName, continents)
		);
	};

	findHardwareMetrics = async (monitorId: string, dateRange: DateRange, intervalMs: number): Promise<HardwareMetrics> => {
		const window = this.toReadWindow(monitorId, dateRange);
		const monitorObjectId = window.monitorId;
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

	findPageSpeedDateRange = async (monitorId: string, dateRange: DateRange): Promise<PageSpeedChecksResult> => {
		const groupedChecks = await CheckRollupModel.aggregate<PageSpeedGroupedCheck>(buildPageSpeedReadStages(this.toReadWindow(monitorId, dateRange)));
		return { monitorType: "pagespeed", groupedChecks };
	};

	findDockerDateRange = async (monitorId: string, dateRange: DateRange): Promise<DockerChecksResult> => {
		const [aggregate, latestDoc] = await Promise.all([
			CheckRollupModel.aggregate<DockerStatsBucket>(buildDockerHostReadStages(this.toReadWindow(monitorId, dateRange))),
			getDockerLatestCheck(this.toObjectId(monitorId)),
		]);
		return {
			monitorType: "docker",
			aggregateData: { totalChecks: aggregate.reduce((sum, bucket) => sum + bucket.totalCount, 0) },
			upChecks: { totalChecks: aggregate.reduce((sum, bucket) => sum + bucket.upCount, 0) },
			aggregate,
			latest: latestDoc
				? {
						containers: latestDoc.containers ?? [],
						summary: latestDoc.containerSummary,
						checkedAt: toDateString(latestDoc.createdAt),
					}
				: null,
		};
	};

	findDockerContainerChecks = async (
		monitorId: string,
		containerName: string,
		dateRange: DateRange
	): Promise<Omit<DockerContainerStats, "restartsInRange">> => {
		const [aggregate, latestDoc] = await Promise.all([
			CheckRollupModel.aggregate<DockerContainerStatsBucket>(buildDockerContainerReadStages(this.toReadWindow(monitorId, dateRange), containerName)),
			getDockerContainerLatestCheck(this.toObjectId(monitorId), containerName),
		]);
		const latestContainer = latestDoc?.containers?.find((container) => container.name === containerName);
		return {
			aggregate,
			latest: latestDoc && latestContainer ? { container: latestContainer, checkedAt: toDateString(latestDoc.createdAt) } : null,
		};
	};

	deleteByMonitorId = async (monitorId: string): Promise<number> => {
		const result = await CheckRollupModel.deleteMany({ monitorId: this.toObjectId(monitorId) });
		return result.deletedCount ?? 0;
	};

	deleteByTeamId = async (teamId: string): Promise<number> => {
		const result = await CheckRollupModel.deleteMany({ teamId: this.toObjectId(teamId) });
		return result.deletedCount ?? 0;
	};

	deleteByMonitorIdsNotIn = async (monitorIds: string[]): Promise<number> => {
		const objectIds = this.toObjectIds(monitorIds);
		const result = await CheckRollupModel.deleteMany({ monitorId: { $nin: objectIds } });
		return result.deletedCount ?? 0;
	};

	deleteOlderThan = async (cutoff: Date): Promise<number> => {
		const result = await CheckRollupModel.deleteMany({ bucketStart: { $lt: cutoff } });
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
