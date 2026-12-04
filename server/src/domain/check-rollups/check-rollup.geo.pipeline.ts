import type { PipelineStage, Types } from "mongoose";
import { ROLLUP_SUM_FIELDS, countOf, sumOf, type RollupReadWindow, type UnionWithStage } from "@/domain/check-rollups/check-rollup.pipeline.js";
import type { GeoContinent } from "@/domain/geo-checks/geo-check.type.js";

const CORE_FIELDS = [...ROLLUP_SUM_FIELDS, "degradedChecks"] as const;

export const buildGeoRollupStages = (from: Date, to: Date, monitorIds?: Types.ObjectId[]): UnionWithStage[] => [
	{ $match: { createdAt: { $gte: from, $lt: to }, ...(monitorIds && { "metadata.monitorId": { $in: monitorIds } }) } },
	{ $unwind: "$results" },
	{
		$group: {
			_id: {
				monitorId: "$metadata.monitorId",
				bucketStart: { $dateTrunc: { date: "$createdAt", unit: "day" } },
				continent: "$results.location.continent",
			},
			teamId: { $first: "$metadata.teamId" },
			type: { $first: "$metadata.type" },
			totalChecks: { $sum: 1 },
			upChecks: { $sum: { $cond: ["$results.status", 1, 0] } },
			responseTimeSum: sumOf("$results.timings.total"),
			responseTimeCount: countOf("$results.timings.total"),
		},
	},
	{ $sort: { "_id.continent": 1 } },
	{
		$group: {
			_id: { monitorId: "$_id.monitorId", bucketStart: "$_id.bucketStart" },
			teamId: { $first: "$teamId" },
			type: { $first: "$type" },
			continents: {
				$push: {
					continent: "$_id.continent",
					totalChecks: "$totalChecks",
					upChecks: "$upChecks",
					responseTimeSum: "$responseTimeSum",
					responseTimeCount: "$responseTimeCount",
				},
			},
		},
	},
	{
		$project: {
			_id: 0,
			monitorId: "$_id.monitorId",
			bucketStart: "$_id.bucketStart",
			teamId: 1,
			type: 1,
			...Object.fromEntries(CORE_FIELDS.map((field) => [field, { $literal: 0 }])),
			updatedAt: "$$NOW",
			geo: { continents: "$continents" },
		},
	},
];

export const buildGeoRollupMergeStage = (collectionName: string): PipelineStage.Merge => ({
	$merge: {
		into: collectionName,
		on: ["monitorId", "bucketStart"],
		whenMatched: [{ $set: { geo: "$$new.geo" } }],
		whenNotMatched: "insert",
	},
});

const averageOf = (sum: string, count: string) => ({ $cond: [{ $gt: [count, 0] }, { $divide: [sum, count] }, null] });

export const buildGeoReadStages = (
	{ monitorId, from, rawFrom, now, dateFormat }: RollupReadWindow,
	geoChecksCollectionName: string,
	continents: GeoContinent[] = []
): PipelineStage[] => [
	{ $match: { monitorId, bucketStart: { $gte: from, $lt: rawFrom } } },
	{ $unionWith: { coll: geoChecksCollectionName, pipeline: buildGeoRollupStages(rawFrom, now, [monitorId]) } },
	{ $unwind: "$geo.continents" },
	...(continents.length > 0 ? [{ $match: { "geo.continents.continent": { $in: continents } } }] : []),
	{
		$group: {
			_id: { bucketDate: { $dateToString: { format: dateFormat, date: "$bucketStart" } }, continent: "$geo.continents.continent" },
			totalChecks: { $sum: "$geo.continents.totalChecks" },
			upChecks: { $sum: "$geo.continents.upChecks" },
			responseTimeSum: { $sum: "$geo.continents.responseTimeSum" },
			responseTimeCount: { $sum: "$geo.continents.responseTimeCount" },
		},
	},
	{
		$project: {
			_id: 0,
			bucketDate: "$_id.bucketDate",
			continent: "$_id.continent",
			avgResponseTime: { $round: [averageOf("$responseTimeSum", "$responseTimeCount"), 2] },
			totalChecks: 1,
			uptimePercentage: { $round: [{ $multiply: [{ $divide: ["$upChecks", "$totalChecks"] }, 100] }, 2] },
		},
	},
	{ $sort: { bucketDate: 1, continent: 1 } },
];
