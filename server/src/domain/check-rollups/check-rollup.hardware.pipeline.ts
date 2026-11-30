import { Types, type PipelineStage } from "mongoose";
import { DISK_COUNTERS, DISK_LEVELS, INTERFACE_COUNTERS, counterPairStages } from "@/domain/checks/check.hardware.pipeline.js";
import { EXCLUDE_DEGRADED_EGRESS_MATCH } from "@/domain/checks/check.query.js";
import { HARDWARE_COUNTER_MAX_GAP_INTERVALS } from "@/domain/checks/check.type.js";
import { ROLLUP_BUCKET_MINUTES, type HardwareMonitorInterval } from "@/domain/check-rollups/check-rollup.type.js";
import { buildCoreRollupStages, type UnionWithStage } from "@/domain/check-rollups/check-rollup.pipeline.js";
import { MS_PER_SECOND } from "@/utils/time.js";

export const HARDWARE_LEVELS = {
	cpuUsage: "$cpu.usage_percent",
	cpuCurrentFrequency: "$cpu.current_frequency",
	memoryUsedBytes: "$memory.used_bytes",
	memoryAvailableBytes: "$memory.available_bytes",
	memoryUsage: "$memory.usage_percent",
} as const;

const levels = Object.entries(HARDWARE_LEVELS);

const sumOf = (field: string) => ({ $sum: { $cond: [{ $isNumber: field }, field, 0] } });
const countOf = (field: string) => ({ $sum: { $cond: [{ $isNumber: field }, 1, 0] } });

const temperatures = { $ifNull: ["$cpu.temperature", []] };
const readingAt = { $arrayElemAt: ["$$reading", "$$sensor"] };

const bucketStart = { $dateTrunc: { date: "$createdAt", unit: "minute", binSize: ROLLUP_BUCKET_MINUTES } };

export const buildHardwareLevelsRollupStages = (from: Date, to: Date, monitorIds?: Types.ObjectId[]): UnionWithStage[] => [
	{
		$match: {
			createdAt: { $gte: from, $lt: to },
			"metadata.type": "hardware",
			...(monitorIds && { "metadata.monitorId": { $in: monitorIds } }),
			...EXCLUDE_DEGRADED_EGRESS_MATCH,
		},
	},
	{
		$group: {
			_id: {
				monitorId: "$metadata.monitorId",
				bucketStart,
			},
			...Object.fromEntries(
				levels.flatMap(([name, field]) => [
					[`${name}Sum`, sumOf(field)],
					[`${name}Count`, countOf(field)],
				])
			),
			readings: { $push: temperatures },
			sensorCount: { $max: { $size: temperatures } },
		},
	},
	{
		$project: {
			_id: 0,
			monitorId: "$_id.monitorId",
			bucketStart: "$_id.bucketStart",
			bucketMinutes: { $literal: ROLLUP_BUCKET_MINUTES },
			hardware: {
				...Object.fromEntries(levels.map(([name]) => [name, { sum: `$${name}Sum`, count: `$${name}Count` }])),
				temperature: {
					$map: {
						input: { $range: [0, "$sensorCount"] },
						as: "sensor",
						in: {
							sum: { $sum: { $map: { input: "$readings", as: "reading", in: { $cond: [{ $isNumber: readingAt }, readingAt, 0] } } } },
							count: { $sum: { $map: { input: "$readings", as: "reading", in: { $cond: [{ $isNumber: readingAt }, 1, 0] } } } },
						},
					},
				},
			},
		},
	},
];

const averageOf = (sum: string, count: string) => ({ $cond: [{ $gt: [count, 0] }, { $divide: [sum, count] }, null] });

const LEVEL_READ_FIELDS = {
	cpuUsage: "cpuUsage",
	currentFrequency: "cpuCurrentFrequency",
	usedBytes: "memoryUsedBytes",
	availableBytes: "memoryAvailableBytes",
	memoryUsage: "memoryUsage",
} as const;

export type HardwareReadWindow = {
	monitorId: Types.ObjectId;
	from: Date;
	rawFrom: Date;
	now: Date;
	dateFormat: string;
	checksCollectionName: string;
};

export const buildHardwareLevelsReadStages = ({
	monitorId,
	from,
	rawFrom,
	now,
	dateFormat,
	checksCollectionName,
}: HardwareReadWindow): PipelineStage[] => {
	const bucket = { $dateToString: { format: dateFormat, date: "$bucketStart" } };
	const readFields = Object.entries(LEVEL_READ_FIELDS);
	return [
		{ $match: { monitorId, bucketStart: { $gte: from, $lt: rawFrom } } },
		{ $unionWith: { coll: checksCollectionName, pipeline: buildCoreRollupStages(rawFrom, now, [monitorId]) } },
		{ $unionWith: { coll: checksCollectionName, pipeline: buildHardwareLevelsRollupStages(rawFrom, now, [monitorId]) } },
		{
			$facet: {
				counts: [{ $group: { _id: null, total: { $sum: "$totalChecks" }, up: { $sum: "$upChecks" } } }],
				levels: [
					{
						$group: {
							_id: bucket,
							totalChecks: { $sum: "$totalChecks" },
							...Object.fromEntries(
								readFields.flatMap(([name, stored]) => [
									[`${name}Sum`, { $sum: `$hardware.${stored}.sum` }],
									[`${name}Count`, { $sum: `$hardware.${stored}.count` }],
								])
							),
						},
					},
					{ $match: { totalChecks: { $gt: 0 } } },
					{ $project: Object.fromEntries(readFields.map(([name]) => [name, averageOf(`$${name}Sum`, `$${name}Count`)])) },
					{ $sort: { _id: 1 } },
				],
				temperatures: [
					{ $unwind: { path: "$hardware.temperature", includeArrayIndex: "sensor" } },
					{
						$group: {
							_id: { bucket, sensor: "$sensor" },
							sum: { $sum: "$hardware.temperature.sum" },
							count: { $sum: "$hardware.temperature.count" },
						},
					},
					{ $project: { value: averageOf("$sum", "$count") } },
				],
			},
		},
	];
};

const toMaxGapMs = (interval: HardwareMonitorInterval) => HARDWARE_COUNTER_MAX_GAP_INTERVALS * interval.intervalMs;

export type HardwareListRollup = {
	list: string;
	output: string;
	identity: Record<string, string>;
	levels: Record<string, string>;
	counters: Record<string, string>;
};

export const DISK_ROLLUP: HardwareListRollup = {
	list: "disk",
	output: "disks",
	identity: { device: "device", mountpoint: "mountpoint" },
	levels: DISK_LEVELS,
	counters: DISK_COUNTERS,
};

export const INTERFACE_ROLLUP: HardwareListRollup = {
	list: "net",
	output: "interfaces",
	identity: { name: "name" },
	levels: {},
	counters: INTERFACE_COUNTERS,
};

const buildHardwareListRollupStages = (
	from: Date,
	to: Date,
	intervals: HardwareMonitorInterval[],
	{ list, output, identity, levels, counters }: HardwareListRollup
): UnionWithStage[] => {
	const monitorIds = intervals.map((interval) => new Types.ObjectId(interval.monitorId));
	const maxGapSeconds = intervals.map((interval) => toMaxGapMs(interval) / MS_PER_SECOND);
	const lookbackMs = Math.max(0, ...intervals.map(toMaxGapMs));
	const identityKeys = Object.keys(identity);
	const identityFields = Object.fromEntries(Object.entries(identity).map(([key, field]) => [key, `$${list}.${field}`]));
	const levelEntries = Object.entries(levels);
	const counterEntries = Object.entries(counters);
	return [
		{
			$match: {
				createdAt: { $gte: new Date(from.getTime() - lookbackMs), $lt: to },
				"metadata.type": "hardware",
				"metadata.monitorId": { $in: monitorIds },
				...EXCLUDE_DEGRADED_EGRESS_MATCH,
			},
		},
		{ $set: { maxGapSeconds: { $arrayElemAt: [maxGapSeconds, { $indexOfArray: [monitorIds, "$metadata.monitorId"] }] } } },
		{ $unwind: `$${list}` },
		{
			$setWindowFields: {
				partitionBy: { monitorId: "$metadata.monitorId", ...identityFields },
				sortBy: { createdAt: 1 },
				output: {
					previous: {
						$shift: {
							by: -1,
							output: {
								at: "$createdAt",
								...Object.fromEntries(counterEntries.map(([name, field]) => [name, `$${list}.${field}`])),
							},
						},
					},
				},
			},
		},
		{ $match: { createdAt: { $gte: from } } },
		{ $set: { seconds: { $divide: [{ $subtract: ["$createdAt", "$previous.at"] }, MS_PER_SECOND] } } },
		{
			$set: Object.assign(
				{},
				...counterEntries.map(([name, field]) => counterPairStages(`$${list}.${field}`, `$previous.${name}`, name, "$maxGapSeconds"))
			),
		},
		{
			$group: {
				_id: { monitorId: "$metadata.monitorId", bucketStart, ...identityFields },
				...Object.fromEntries(
					levelEntries.flatMap(([name, field]) => [
						[`${name}Sum`, sumOf(`$${list}.${field}`)],
						[`${name}Count`, countOf(`$${list}.${field}`)],
					])
				),
				...Object.fromEntries(
					counterEntries.flatMap(([name]) => [
						[`${name}Change`, { $sum: `$${name}Change` }],
						[`${name}Seconds`, { $sum: `$${name}Seconds` }],
					])
				),
			},
		},
		{ $sort: Object.fromEntries(identityKeys.map((key) => [`_id.${key}`, 1 as const])) },
		{
			$group: {
				_id: { monitorId: "$_id.monitorId", bucketStart: "$_id.bucketStart" },
				items: {
					$push: {
						...Object.fromEntries(identityKeys.map((key) => [key, `$_id.${key}`])),
						...Object.fromEntries(levelEntries.map(([name]) => [name, { sum: `$${name}Sum`, count: `$${name}Count` }])),
						...Object.fromEntries(counterEntries.map(([name]) => [name, { change: `$${name}Change`, seconds: `$${name}Seconds` }])),
					},
				},
			},
		},
		{
			$project: {
				_id: 0,
				monitorId: "$_id.monitorId",
				bucketStart: "$_id.bucketStart",
				bucketMinutes: { $literal: ROLLUP_BUCKET_MINUTES },
				hardware: { [output]: "$items" },
			},
		},
	];
};

export const buildHardwareDisksRollupStages = (from: Date, to: Date, intervals: HardwareMonitorInterval[]): UnionWithStage[] =>
	buildHardwareListRollupStages(from, to, intervals, DISK_ROLLUP);

export const buildHardwareInterfacesRollupStages = (from: Date, to: Date, intervals: HardwareMonitorInterval[]): UnionWithStage[] =>
	buildHardwareListRollupStages(from, to, intervals, INTERFACE_ROLLUP);

const withoutNull = (field: string) => ({ $setDifference: [field, [null]] });

export const buildHardwareRaidRollupStages = (from: Date, to: Date, monitorIds?: Types.ObjectId[]): UnionWithStage[] => [
	{
		$match: {
			createdAt: { $gte: from, $lt: to },
			"metadata.type": "hardware",
			...(monitorIds && { "metadata.monitorId": { $in: monitorIds } }),
			...EXCLUDE_DEGRADED_EGRESS_MATCH,
		},
	},
	{ $unwind: "$raid" },
	{
		$group: {
			_id: { monitorId: "$metadata.monitorId", bucketStart, device: "$raid.device" },
			states: { $addToSet: "$raid.state" },
			syncActions: { $addToSet: "$raid.sync_action" },
			maxDegradedDisks: { $max: "$raid.degraded_disks" },
		},
	},
	{ $sort: { "_id.device": 1 } },
	{
		$group: {
			_id: { monitorId: "$_id.monitorId", bucketStart: "$_id.bucketStart" },
			raid: {
				$push: {
					device: "$_id.device",
					states: withoutNull("$states"),
					syncActions: withoutNull("$syncActions"),
					maxDegradedDisks: "$maxDegradedDisks",
				},
			},
		},
	},
	{
		$project: {
			_id: 0,
			monitorId: "$_id.monitorId",
			bucketStart: "$_id.bucketStart",
			bucketMinutes: { $literal: ROLLUP_BUCKET_MINUTES },
			hardware: { raid: "$raid" },
		},
	},
];

const buildHardwareListReadStages = (
	{ monitorId, from, rawFrom, now, dateFormat, checksCollectionName }: HardwareReadWindow,
	intervalMs: number,
	rollup: HardwareListRollup
): PipelineStage[] => {
	const { output, identity, levels, counters } = rollup;
	const entry = `$hardware.${output}`;
	const identityKeys = Object.keys(identity);
	const levelNames = Object.keys(levels);
	const counterNames = Object.keys(counters);
	const interval = { monitorId: monitorId.toString(), intervalMs };
	return [
		{ $match: { monitorId, bucketStart: { $gte: from, $lt: rawFrom } } },
		{ $unionWith: { coll: checksCollectionName, pipeline: buildHardwareListRollupStages(rawFrom, now, [interval], rollup) } },
		{ $unwind: entry },
		{
			$group: {
				_id: {
					bucket: { $dateToString: { format: dateFormat, date: "$bucketStart" } },
					...Object.fromEntries(identityKeys.map((key) => [key, `${entry}.${key}`])),
				},
				...Object.fromEntries(
					levelNames.flatMap((name) => [
						[`${name}Sum`, { $sum: `${entry}.${name}.sum` }],
						[`${name}Count`, { $sum: `${entry}.${name}.count` }],
					])
				),
				...Object.fromEntries(
					counterNames.flatMap((name) => [
						[`${name}Change`, { $sum: `${entry}.${name}.change` }],
						[`${name}Seconds`, { $sum: `${entry}.${name}.seconds` }],
					])
				),
			},
		},
		{
			$project: {
				...Object.fromEntries(levelNames.map((name) => [name, averageOf(`$${name}Sum`, `$${name}Count`)])),
				...Object.fromEntries(counterNames.flatMap((name) => [`${name}Change`, `${name}Seconds`]).map((field) => [field, 1])),
			},
		},
		{ $sort: { ...Object.fromEntries(identityKeys.map((key) => [`_id.${key}`, 1 as const])), "_id.bucket": 1 } },
	];
};

export const buildHardwareDisksReadStages = (window: HardwareReadWindow, intervalMs: number): PipelineStage[] =>
	buildHardwareListReadStages(window, intervalMs, DISK_ROLLUP);

export const buildHardwareInterfacesReadStages = (window: HardwareReadWindow, intervalMs: number): PipelineStage[] =>
	buildHardwareListReadStages(window, intervalMs, INTERFACE_ROLLUP);

const unionOf = (field: string) => ({ $reduce: { input: field, initialValue: [], in: { $setUnion: ["$$value", "$$this"] } } });

export const buildHardwareRaidReadStages = ({
	monitorId,
	from,
	rawFrom,
	now,
	dateFormat,
	checksCollectionName,
}: HardwareReadWindow): PipelineStage[] => [
	{ $match: { monitorId, bucketStart: { $gte: from, $lt: rawFrom } } },
	{ $unionWith: { coll: checksCollectionName, pipeline: buildHardwareRaidRollupStages(rawFrom, now, [monitorId]) } },
	{ $unwind: "$hardware.raid" },
	{
		$group: {
			_id: { bucket: { $dateToString: { format: dateFormat, date: "$bucketStart" } }, device: "$hardware.raid.device" },
			states: { $push: "$hardware.raid.states" },
			syncActions: { $push: "$hardware.raid.syncActions" },
			maxDegradedDisks: { $max: "$hardware.raid.maxDegradedDisks" },
		},
	},
	{ $project: { states: unionOf("$states"), syncActions: unionOf("$syncActions"), maxDegradedDisks: 1 } },
	{ $sort: { "_id.device": 1, "_id.bucket": 1 } },
];

export const buildHardwareRollupMergeStage = (collectionName: string): PipelineStage.Merge => ({
	$merge: {
		into: collectionName,
		on: ["monitorId", "bucketStart", "bucketMinutes"],
		whenMatched: [{ $set: { hardware: { $mergeObjects: ["$hardware", "$$new.hardware"] } } }],
		whenNotMatched: "discard",
	},
});
