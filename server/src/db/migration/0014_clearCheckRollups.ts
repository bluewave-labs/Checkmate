import { CheckRollupModel } from "../../domain/check-rollups/check-rollup.model.js";
import type { ILogger } from "@/utils/logger/logger.js";

export async function clearCheckRollups(logger: ILogger): Promise<void> {
	const SERVICE_NAME = "Migration:ClearCheckRollups";
	const log = logger.child({ service: SERVICE_NAME });

	try {
		const result = await CheckRollupModel.deleteMany({});
		log.info({ deletedCount: result.deletedCount }, "Cleared check rollups, the rollup job rebuilds them as daily rows");
	} catch (error) {
		log.error({ err: error }, "Error clearing check rollups");
		throw error;
	}
}
