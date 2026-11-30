import { CheckModel } from "../../domain/checks/check.model.js";
import { CheckRollupModel } from "../../domain/check-rollups/check-rollup.model.js";
import { MonitorModel } from "../../domain/monitors/monitor.model.js";
import MongoCheckRollupsRepository from "../../domain/check-rollups/check-rollup.repository.mongo.js";
import { ROLLUP_BUCKET_MINUTES, ROLLUP_CHUNK_HOURS, floorToRollupBucket } from "../../domain/check-rollups/check-rollup.type.js";
import type { ILogger } from "@/utils/logger/logger.js";
import { MS_PER_HOUR } from "@/utils/time.js";

const CHUNK_MS = ROLLUP_CHUNK_HOURS * MS_PER_HOUR;

export async function backfillHardwareRollups(logger: ILogger): Promise<void> {
	const SERVICE_NAME = "Migration:BackfillHardwareRollups";
	const log = logger.child({ service: SERVICE_NAME });

	try {
		const rowWithoutBlock = await CheckRollupModel.exists({ type: "hardware", bucketMinutes: ROLLUP_BUCKET_MINUTES, hardware: { $exists: false } });
		if (!rowWithoutBlock) {
			log.info("No hardware rollup rows without a hardware block, nothing to backfill");
			return;
		}

		const monitors = await MonitorModel.find({ type: "hardware" }, { interval: 1 }).lean();
		if (monitors.length === 0) {
			log.info("No hardware monitors, nothing to backfill");
			return;
		}

		const oldest = await CheckModel.findOne({ "metadata.type": "hardware" }).sort({ createdAt: 1 }).select({ createdAt: 1 }).lean();
		if (!oldest) {
			log.info("No hardware checks, nothing to backfill");
			return;
		}

		const hardwareIntervals = monitors.map((monitor) => ({ monitorId: monitor._id.toString(), intervalMs: monitor.interval }));
		const from = floorToRollupBucket(oldest.createdAt.getTime());
		const to = floorToRollupBucket(Date.now());
		const repository = new MongoCheckRollupsRepository();

		log.info({ from: new Date(from), to: new Date(to), monitors: monitors.length }, "Starting hardware rollup backfill");
		for (let chunkStart = from; chunkStart < to; chunkStart += CHUNK_MS) {
			const chunkEnd = Math.min(chunkStart + CHUNK_MS, to);
			await repository.rollUpHardware(new Date(chunkStart), new Date(chunkEnd), hardwareIntervals);
		}
		log.info("Backfilled the hardware block on rollup rows");
	} catch (error) {
		log.error({ err: error }, "Error backfilling hardware rollups");
		throw error;
	}
}
