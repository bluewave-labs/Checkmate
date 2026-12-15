import DockerLogModel, { DockerLogDocument } from "@/domain/docker/docker-log.model.js";
import { IDockerLogsRepository } from "@/domain/docker/docker-log.repository.interface.js";
import { DockerLog } from "@/domain/docker/docker-log.type.js";
import { toDateString, toStringId } from "@/utils/mongoMappers.js";
import { MongoRepository } from "@/db/db.mongo.repository.base.js";

const SERVICE_NAME = "DockerLogsRepository";

class MongoDockerLogsRepository extends MongoRepository implements IDockerLogsRepository {
	static SERVICE_NAME = SERVICE_NAME;

	private toEntity = (doc: DockerLogDocument): DockerLog => {
		return {
			id: toStringId(doc._id),
			metadata: {
				monitorId: toStringId(doc.metadata.monitorId),
				teamId: toStringId(doc.metadata.teamId),
				containerId: doc.metadata.containerId,
				containerName: doc.metadata.containerName,
			},
			lines: (doc.lines ?? []).map((line) => ({ ts: line.ts, stream: line.stream, text: line.text ?? "" })),
			gap: doc.gap ?? false,
			checkedAt: toDateString(doc.checkedAt),
			expiry: toDateString(doc.expiry),
			createdAt: toDateString(doc.createdAt),
			updatedAt: toDateString(doc.updatedAt),
		};
	};

	createDockerLogs = async (logs: Omit<DockerLog, "id" | "createdAt" | "updatedAt">[]): Promise<number> => {
		if (logs.length === 0) return 0;
		const docs = await DockerLogModel.insertMany(
			logs.map((log) => {
				return {
					metadata: {
						monitorId: this.toObjectId(log.metadata.monitorId),
						teamId: this.toObjectId(log.metadata.teamId),
						containerId: log.metadata.containerId,
						containerName: log.metadata.containerName,
					},
					lines: log.lines,
					gap: log.gap,
					checkedAt: new Date(log.checkedAt),
					expiry: new Date(log.expiry),
				};
			}),
			{ ordered: false }
		);
		return docs.length;
	};

	findLastLineTimestamp = async (monitorId: string, containerId: string): Promise<string | null> => {
		const doc = await DockerLogModel.findOne({
			"metadata.monitorId": this.toObjectId(monitorId),
			"metadata.containerId": containerId,
		})
			.sort({ checkedAt: -1 })
			.select({ lines: { $slice: -1 } })
			.lean<Pick<DockerLogDocument, "lines">>();
		return doc?.lines?.[0]?.ts ?? null;
	};

	findByContainerName = async ({
		monitorId,
		containerName,
		before,
		after,
		limit,
	}: {
		monitorId: string;
		containerName: string;
		before?: Date;
		after?: Date;
		limit: number;
	}): Promise<DockerLog[]> => {
		const docs = await DockerLogModel.find({
			"metadata.monitorId": this.toObjectId(monitorId),
			"metadata.containerName": containerName,
			...(before ? { checkedAt: { $lt: before } } : {}),
			...(after ? { checkedAt: { $gt: after } } : {}),
		})
			.sort({ checkedAt: after ? 1 : -1 })
			.limit(limit)
			.lean<DockerLogDocument[]>();
		const entities = docs.map(this.toEntity);
		return after ? entities.reverse() : entities;
	};

	deleteByMonitorId = async (monitorId: string) =>
		(await DockerLogModel.deleteMany({ "metadata.monitorId": this.toObjectId(monitorId) })).deletedCount ?? 0;

	deleteByTeamId = async (teamId: string) => (await DockerLogModel.deleteMany({ "metadata.teamId": this.toObjectId(teamId) })).deletedCount ?? 0;

	deleteByMonitorIdsNotIn = async (monitorIds: string[]) =>
		(await DockerLogModel.deleteMany({ "metadata.monitorId": { $nin: this.toObjectIds(monitorIds) } })).deletedCount ?? 0;
}

export default MongoDockerLogsRepository;
