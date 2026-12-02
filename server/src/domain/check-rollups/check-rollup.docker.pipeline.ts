import type { PipelineStage, Types } from "mongoose";
import { EXCLUDE_DEGRADED_EGRESS_MATCH } from "@/domain/checks/check.query.js";
import { countOf, sumOf, type UnionWithStage } from "@/domain/check-rollups/check-rollup.pipeline.js";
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
