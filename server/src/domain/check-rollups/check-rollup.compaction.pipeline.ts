import type { PipelineStage } from "mongoose";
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
