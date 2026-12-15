import type { PipelineStage, Types } from "mongoose";
import { EXCLUDE_DEGRADED_EGRESS_MATCH } from "@/domain/checks/check.query.js";
import { buildCoreRollupStages, countOf, sumOf, type RollupReadWindow, type UnionWithStage } from "@/domain/check-rollups/check-rollup.pipeline.js";
import { DockerContainerMetrics, DockerSummaryMetrics } from "@/domain/docker/docker.type.js";

export const buildDockerHostRollupStages = (from: Date, to: Date, monitorIds?: Types.ObjectId[]): UnionWithStage[] => [
	{
		$match: {
			createdAt: { $gte: from, $lt: to },
			"metadata.type": "docker",
			...(monitorIds && { "metadata.monitorId": { $in: monitorIds } }),
			...EXCLUDE_DEGRADED_EGRESS_MATCH,
		},
	},
	{
		$group: {
			_id: { monitorId: "$metadata.monitorId", bucketStart: { $dateTrunc: { date: "$createdAt", unit: "day" } } },
			...Object.fromEntries(
				DockerSummaryMetrics.flatMap((metric) => [
					[`${metric}Sum`, sumOf(`$containerSummary.${metric}`)],
					[`${metric}Count`, countOf(`$containerSummary.${metric}`)],
				])
			),
		},
	},
	{
		$project: {
			_id: 0,
			monitorId: "$_id.monitorId",
			bucketStart: "$_id.bucketStart",
			docker: Object.fromEntries(DockerSummaryMetrics.map((metric) => [metric, { sum: `$${metric}Sum`, count: `$${metric}Count` }])),
		},
	},
];

export const buildDockerContainersRollupStages = (from: Date, to: Date, monitorIds?: Types.ObjectId[]): UnionWithStage[] => [
	{
		$match: {
			createdAt: { $gte: from, $lt: to },
			"metadata.type": "docker",
			...(monitorIds && { "metadata.monitorId": { $in: monitorIds } }),
			...EXCLUDE_DEGRADED_EGRESS_MATCH,
		},
	},
	{ $unwind: "$containers" },
	{
		$group: {
			_id: {
				monitorId: "$metadata.monitorId",
				bucketStart: { $dateTrunc: { date: "$createdAt", unit: "day" } },
				name: "$containers.name",
			},
			...Object.fromEntries(
				DockerContainerMetrics.flatMap((metric) => [
					[`${metric}Sum`, sumOf(`$containers.${metric}`)],
					[`${metric}Count`, countOf(`$containers.${metric}`)],
				])
			),
			minRestartCount: { $min: "$containers.restartCount" },
			maxRestartCount: { $max: "$containers.restartCount" },
		},
	},
	{ $sort: { "_id.name": 1 } },
	{
		$group: {
			_id: { monitorId: "$_id.monitorId", bucketStart: "$_id.bucketStart" },
			containers: {
				$push: {
					name: "$_id.name",
					...Object.fromEntries(DockerContainerMetrics.map((metric) => [metric, { sum: `$${metric}Sum`, count: `$${metric}Count` }])),
					minRestartCount: "$minRestartCount",
					maxRestartCount: "$maxRestartCount",
				},
			},
		},
	},
	{
		$project: {
			_id: 0,
			monitorId: "$_id.monitorId",
			bucketStart: "$_id.bucketStart",
			docker: { containers: "$containers" },
		},
	},
];

export const buildDockerRollupMergeStage = (collectionName: string): PipelineStage.Merge => ({
	$merge: {
		into: collectionName,
		on: ["monitorId", "bucketStart"],
		whenMatched: [{ $set: { docker: { $mergeObjects: ["$docker", "$$new.docker"] } } }],
		whenNotMatched: "discard",
	},
});

const averageOf = (sum: string, count: string) => ({ $cond: [{ $gt: [count, 0] }, { $divide: [sum, count] }, null] });
const capitalize = (name: string) => `${name.charAt(0).toUpperCase()}${name.slice(1)}`;

export const buildDockerHostReadStages = ({ monitorId, from, rawFrom, now, dateFormat, checksCollectionName }: RollupReadWindow): PipelineStage[] => [
	{ $match: { monitorId, bucketStart: { $gte: from, $lt: rawFrom } } },
	{ $unionWith: { coll: checksCollectionName, pipeline: buildCoreRollupStages(rawFrom, now, [monitorId]) } },
	{ $unionWith: { coll: checksCollectionName, pipeline: buildDockerHostRollupStages(rawFrom, now, [monitorId]) } },
	{
		$group: {
			_id: { $dateToString: { format: dateFormat, date: "$bucketStart" } },
			totalCount: { $sum: "$totalChecks" },
			upCount: { $sum: "$upChecks" },
			responseTimeSum: { $sum: "$responseTimeSum" },
			responseTimeCount: { $sum: "$responseTimeCount" },
			...Object.fromEntries(
				DockerSummaryMetrics.flatMap((metric) => [
					[`${metric}SummarySum`, { $sum: `$docker.${metric}.sum` }],
					[`${metric}SummaryCount`, { $sum: `$docker.${metric}.count` }],
				])
			),
		},
	},
	{ $match: { totalCount: { $gt: 0 } } },
	{ $sort: { _id: 1 } },
	{
		$project: {
			avgResponseTime: averageOf("$responseTimeSum", "$responseTimeCount"),
			upCount: 1,
			totalCount: 1,
			...Object.fromEntries(
				DockerSummaryMetrics.map((metric) => [`avg${capitalize(metric)}`, averageOf(`$${metric}SummarySum`, `$${metric}SummaryCount`)])
			),
		},
	},
];

export const buildDockerContainerReadStages = (
	{ monitorId, from, rawFrom, now, dateFormat, checksCollectionName }: RollupReadWindow,
	containerName: string
): PipelineStage[] => [
	{ $match: { monitorId, bucketStart: { $gte: from, $lt: rawFrom } } },
	{ $unionWith: { coll: checksCollectionName, pipeline: buildDockerContainersRollupStages(rawFrom, now, [monitorId]) } },
	{ $unwind: "$docker.containers" },
	{ $match: { "docker.containers.name": containerName } },
	{
		$group: {
			_id: { $dateToString: { format: dateFormat, date: "$bucketStart" } },
			...Object.fromEntries(
				DockerContainerMetrics.flatMap((metric) => [
					[`${metric}Sum`, { $sum: `$docker.containers.${metric}.sum` }],
					[`${metric}Count`, { $sum: `$docker.containers.${metric}.count` }],
				])
			),
			minRestartCount: { $min: "$docker.containers.minRestartCount" },
			maxRestartCount: { $max: "$docker.containers.maxRestartCount" },
		},
	},
	{ $sort: { _id: 1 } },
	{
		$project: {
			...Object.fromEntries(DockerContainerMetrics.map((metric) => [`avg${capitalize(metric)}`, averageOf(`$${metric}Sum`, `$${metric}Count`)])),
			minRestartCount: 1,
			maxRestartCount: 1,
		},
	},
];
