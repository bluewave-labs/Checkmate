import { UserModel } from "../../domain/users/user.model.js";
import type { ILogger } from "@/utils/logger/logger.js";

export async function backfillUserNotificationsSeenAt(logger: ILogger): Promise<void> {
	const SERVICE_NAME = "Migration:BackfillUserNotificationsSeenAt";
	const log = logger.child({ service: SERVICE_NAME });

	try {
		log.info("Starting user notificationsSeenAt backfill");

		const result = await UserModel.updateMany(
			{ notificationsSeenAt: { $exists: false } },
			{ $set: { notificationsSeenAt: new Date() } },
			{ timestamps: false }
		);

		log.info({ modifiedCount: result.modifiedCount }, "Backfilled notificationsSeenAt on users");
	} catch (error) {
		log.error({ err: error }, "Error backfilling user notificationsSeenAt");
		throw error;
	}
}
