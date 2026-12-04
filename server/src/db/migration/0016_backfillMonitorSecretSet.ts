import { MonitorModel } from "../../domain/monitors/monitor.model.js";
import type { ILogger } from "@/utils/logger/logger.js";

export async function backfillMonitorSecretSet(logger: ILogger): Promise<void> {
	const SERVICE_NAME = "Migration:BackfillMonitorSecretSet";
	const log = logger.child({ service: SERVICE_NAME });

	try {
		log.info("Starting monitor secretSet backfill");

		const result = await MonitorModel.updateMany({ secret: { $type: "string", $regex: /\S/ } }, { $set: { secretSet: true } });

		log.info({ modifiedCount: result.modifiedCount }, "Backfilled secretSet on monitors");
	} catch (error) {
		log.error({ err: error }, "Error backfilling monitor secretSet");
		throw error;
	}
}
