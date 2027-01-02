import { NotificationModel } from "../../domain/notifications/notification.model.js";
import { WebhookUrlChannels } from "../../domain/notifications/notification.type.js";
import type { ILogger } from "@/utils/logger/logger.js";

const HAS_ADDRESS = { $type: "string" };

export async function splitNotificationAddress(logger: ILogger): Promise<void> {
	const SERVICE_NAME = "Migration:SplitNotificationAddress";
	const log = logger.child({ service: SERVICE_NAME });

	try {
		log.info("Starting notification address split");

		const webhooks = await NotificationModel.updateMany({ type: { $in: WebhookUrlChannels }, address: HAS_ADDRESS }, [
			{ $set: { webhookUrl: "$address" } },
			{ $unset: "address" },
		]);
		const pagerDuty = await NotificationModel.updateMany({ type: "pager_duty", address: HAS_ADDRESS }, [
			{ $set: { accessToken: "$address" } },
			{ $unset: "address" },
		]);

		log.info({ webhooks: webhooks.modifiedCount, pagerDuty: pagerDuty.modifiedCount }, "Split notification addresses");
	} catch (error) {
		log.error({ err: error }, "Error splitting notification addresses");
		throw error;
	}
}
