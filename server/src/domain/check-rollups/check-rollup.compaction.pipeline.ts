import type { PipelineStage } from "mongoose";
import {
	DISK_ROLLUP,
	HARDWARE_LEVELS,
	INTERFACE_ROLLUP,
	buildHardwareRollupMergeStage,
	type HardwareListRollup,
} from "@/domain/check-rollups/check-rollup.hardware.pipeline.js";
import { ROLLUP_SUM_FIELDS, UPTIME_PHASES, buildRollupMergeStage } from "@/domain/check-rollups/check-rollup.pipeline.js";
import { ROLLUP_BUCKET_MINUTES, ROLLUP_DAILY_BUCKET_MINUTES } from "@/domain/check-rollups/check-rollup.type.js";

const CORE_FIELDS = [...ROLLUP_SUM_FIELDS, "degradedChecks"] as const;
const UPTIME_FIELDS = UPTIME_PHASES.map((phase) => `${phase}Sum`);

const dayId = { monitorId: "$monitorId", bucketStart: { $dateTrunc: { date: "$bucketStart", unit: "day" } } };

export const dayOfFineRows = (dayStart: Date, dayEnd: Date) => ({
	bucketMinutes: ROLLUP_BUCKET_MINUTES,
	bucketStart: { $gte: dayStart, $lt: dayEnd },
});

export const buildCoreCompactionStages = (dayStart: Date, dayEnd: Date, collectionName: string): PipelineStage[] => [
	{ $match: dayOfFineRows(dayStart, dayEnd) },
	{
		$group: {
			_id: dayId,
			teamId: { $first: "$teamId" },
			type: { $first: "$type" },
			...Object.fromEntries(CORE_FIELDS.map((field) => [field, { $sum: `$${field}` }])),
			...Object.fromEntries(UPTIME_FIELDS.map((field) => [field, { $sum: `$uptime.${field}` }])),
			uptimeRows: { $sum: { $cond: [{ $eq: [{ $type: "$uptime" }, "object"] }, 1, 0] } },
		},
	},
	{
		$project: {
			_id: 0,
			monitorId: "$_id.monitorId",
			bucketStart: "$_id.bucketStart",
			bucketMinutes: { $literal: ROLLUP_DAILY_BUCKET_MINUTES },
			teamId: 1,
			type: 1,
			...Object.fromEntries(CORE_FIELDS.map((field) => [field, 1])),
			updatedAt: "$$NOW",
			uptime: {
				$cond: [{ $gt: ["$uptimeRows", 0] }, Object.fromEntries(UPTIME_FIELDS.map((field) => [field, `$${field}`])), "$$REMOVE"],
			},
		},
	},
	buildRollupMergeStage(collectionName),
];

const HARDWARE_LEVEL_NAMES = Object.keys(HARDWARE_LEVELS);

const dailyRow = { _id: 0, monitorId: "$_id.monitorId", bucketStart: "$_id.bucketStart", bucketMinutes: { $literal: ROLLUP_DAILY_BUCKET_MINUTES } };

const dayOfHardwareRows = (dayStart: Date, dayEnd: Date) => ({ ...dayOfFineRows(dayStart, dayEnd), hardware: { $exists: true } });

const temperatures = { $ifNull: ["$hardware.temperature", []] };
const sumAcrossReadings = (part: "sum" | "count") => ({
	$sum: { $map: { input: "$readings", as: "reading", in: { $arrayElemAt: [`$$reading.${part}`, "$$sensor"] } } },
});

export const buildHardwareLevelsCompactionStages = (dayStart: Date, dayEnd: Date, collectionName: string): PipelineStage[] => [
	{ $match: dayOfHardwareRows(dayStart, dayEnd) },
	{
		$group: {
			_id: dayId,
			...Object.fromEntries(
				HARDWARE_LEVEL_NAMES.flatMap((name) => [
					[`${name}Sum`, { $sum: `$hardware.${name}.sum` }],
					[`${name}Count`, { $sum: `$hardware.${name}.count` }],
				])
			),
			readings: { $push: temperatures },
			sensorCount: { $max: { $size: temperatures } },
		},
	},
	{
		$project: {
			...dailyRow,
			hardware: {
				...Object.fromEntries(HARDWARE_LEVEL_NAMES.map((name) => [name, { sum: `$${name}Sum`, count: `$${name}Count` }])),
				temperature: {
					$map: {
						input: { $range: [0, "$sensorCount"] },
						as: "sensor",
						in: { sum: sumAcrossReadings("sum"), count: sumAcrossReadings("count") },
					},
				},
			},
		},
	},
	buildHardwareRollupMergeStage(collectionName),
];

const buildHardwareListCompactionStages = (
	dayStart: Date,
	dayEnd: Date,
	collectionName: string,
	{ output, identity, levels, counters }: HardwareListRollup
): PipelineStage[] => {
	const item = `$hardware.${output}`;
	const identityKeys = Object.keys(identity);
	const levelNames = Object.keys(levels);
	const counterNames = Object.keys(counters);
	return [
		{ $match: dayOfHardwareRows(dayStart, dayEnd) },
		{ $unwind: item },
		{
			$group: {
				_id: { ...dayId, ...Object.fromEntries(identityKeys.map((key) => [key, `${item}.${key}`])) },
				...Object.fromEntries(
					levelNames.flatMap((name) => [
						[`${name}Sum`, { $sum: `${item}.${name}.sum` }],
						[`${name}Count`, { $sum: `${item}.${name}.count` }],
					])
				),
				...Object.fromEntries(
					counterNames.flatMap((name) => [
						[`${name}Change`, { $sum: `${item}.${name}.change` }],
						[`${name}Seconds`, { $sum: `${item}.${name}.seconds` }],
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
						...Object.fromEntries(levelNames.map((name) => [name, { sum: `$${name}Sum`, count: `$${name}Count` }])),
						...Object.fromEntries(counterNames.map((name) => [name, { change: `$${name}Change`, seconds: `$${name}Seconds` }])),
					},
				},
			},
		},
		{ $project: { ...dailyRow, hardware: { [output]: "$items" } } },
		buildHardwareRollupMergeStage(collectionName),
	];
};

export const buildHardwareDisksCompactionStages = (dayStart: Date, dayEnd: Date, collectionName: string): PipelineStage[] =>
	buildHardwareListCompactionStages(dayStart, dayEnd, collectionName, DISK_ROLLUP);

export const buildHardwareInterfacesCompactionStages = (dayStart: Date, dayEnd: Date, collectionName: string): PipelineStage[] =>
	buildHardwareListCompactionStages(dayStart, dayEnd, collectionName, INTERFACE_ROLLUP);

const unionOf = (sets: string) => ({ $reduce: { input: sets, initialValue: [], in: { $setUnion: ["$$value", "$$this"] } } });

export const buildHardwareRaidCompactionStages = (dayStart: Date, dayEnd: Date, collectionName: string): PipelineStage[] => [
	{ $match: dayOfHardwareRows(dayStart, dayEnd) },
	{ $unwind: "$hardware.raid" },
	{
		$group: {
			_id: { ...dayId, device: "$hardware.raid.device" },
			states: { $push: "$hardware.raid.states" },
			syncActions: { $push: "$hardware.raid.syncActions" },
			maxDegradedDisks: { $max: "$hardware.raid.maxDegradedDisks" },
		},
	},
	{ $sort: { "_id.device": 1 } },
	{
		$group: {
			_id: { monitorId: "$_id.monitorId", bucketStart: "$_id.bucketStart" },
			raid: {
				$push: {
					device: "$_id.device",
					states: unionOf("$states"),
					syncActions: unionOf("$syncActions"),
					maxDegradedDisks: "$maxDegradedDisks",
				},
			},
		},
	},
	{ $project: { ...dailyRow, hardware: { raid: "$raid" } } },
	buildHardwareRollupMergeStage(collectionName),
];
