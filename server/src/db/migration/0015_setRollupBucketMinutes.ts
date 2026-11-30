import { CheckRollupModel } from "../../domain/check-rollups/check-rollup.model.js";
import { ROLLUP_BUCKET_MINUTES } from "../../domain/check-rollups/check-rollup.type.js";
import type { ILogger } from "@/utils/logger/logger.js";

export async function setRollupBucketMinutes(logger: ILogger): Promise<void> {
	const SERVICE_NAME = "Migration:SetRollupBucketMinutes";
	const log = logger.child({ service: SERVICE_NAME });

	try {
		const result = await CheckRollupModel.collection.updateMany(
			{ bucketMinutes: { $exists: false } },
			{ $set: { bucketMinutes: ROLLUP_BUCKET_MINUTES } }
		);
		log.info({ modifiedCount: result.modifiedCount }, "Set bucketMinutes on rollup rows");
	} catch (error) {
		log.error({ err: error }, "Error setting bucketMinutes on rollup rows");
		throw error;
	}
}
