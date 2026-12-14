import { ApiKeyModel } from "../../domain/api-keys/api-key.model.js";
import type { ILogger } from "@/utils/logger/logger.js";

const WITHOUT_ROLE = { role: { $exists: false } };

export async function backfillApiKeyRole(logger: ILogger): Promise<void> {
	const SERVICE_NAME = "Migration:BackfillApiKeyRole";
	const log = logger.child({ service: SERVICE_NAME });

	try {
		log.info("Starting API key role backfill");

		const admins = await ApiKeyModel.updateMany({ ...WITHOUT_ROLE, scopes: /:write$/ }, { $set: { role: "admin" } }, { timestamps: false });
		const users = await ApiKeyModel.updateMany(WITHOUT_ROLE, { $set: { role: "user" } }, { timestamps: false });

		log.info({ admins: admins.modifiedCount, users: users.modifiedCount }, "Backfilled role on API keys");
	} catch (error) {
		log.error({ err: error }, "Error backfilling API key role");
		throw error;
	}
}
