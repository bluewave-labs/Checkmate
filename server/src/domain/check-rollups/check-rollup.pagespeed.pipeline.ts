import type { PipelineStage, Types } from "mongoose";
import { EXCLUDE_DEGRADED_EGRESS_MATCH } from "@/domain/checks/check.query.js";
import { PageSpeedScores } from "@/domain/checks/check.type.js";
import type { UnionWithStage } from "@/domain/check-rollups/check-rollup.pipeline.js";

const sumOf = (field: string) => ({ $sum: { $cond: [{ $isNumber: field }, field, 0] } });
const countOf = (field: string) => ({ $sum: { $cond: [{ $isNumber: field }, 1, 0] } });

export const buildPageSpeedRollupStages = (from: Date, to: Date, monitorIds?: Types.ObjectId[]): UnionWithStage[] => [
	{
		$match: {
			createdAt: { $gte: from, $lt: to },
			"metadata.type": "pagespeed",
			...(monitorIds && { "metadata.monitorId": { $in: monitorIds } }),
			...EXCLUDE_DEGRADED_EGRESS_MATCH,
		},
	},
	{
		$group: {
			_id: { monitorId: "$metadata.monitorId", bucketStart: { $dateTrunc: { date: "$createdAt", unit: "day" } } },
			...Object.fromEntries(
				PageSpeedScores.flatMap((score) => [
					[`${score}Sum`, sumOf(`$${score}`)],
					[`${score}Count`, countOf(`$${score}`)],
				])
			),
		},
	},
	{
		$project: {
			_id: 0,
			monitorId: "$_id.monitorId",
			bucketStart: "$_id.bucketStart",
			pagespeed: Object.fromEntries(PageSpeedScores.map((score) => [score, { sum: `$${score}Sum`, count: `$${score}Count` }])),
		},
	},
];

export const buildPageSpeedRollupMergeStage = (collectionName: string): PipelineStage.Merge => ({
	$merge: {
		into: collectionName,
		on: ["monitorId", "bucketStart"],
		whenMatched: [{ $set: { pagespeed: "$$new.pagespeed" } }],
		whenNotMatched: "discard",
	},
});
