import type { Collection } from "mongoose";
import { ProxyModel } from "../../domain/proxies/proxy.model.js";
import { AppSettingsModel } from "../../domain/app-settings/app-settings.model.js";
import { NotificationModel } from "../../domain/notifications/notification.model.js";
import type { ILogger } from "@/utils/logger/logger.js";

const HAS_VALUE = { $type: "string", $regex: /\S/ };

const backfillFlag = async (collection: Collection, field: string, flag: string): Promise<number> => {
	const result = await collection.updateMany({ [field]: HAS_VALUE }, { $set: { [flag]: true } });
	return result.modifiedCount;
};

export async function backfillSecretFlags(logger: ILogger): Promise<void> {
	const SERVICE_NAME = "Migration:BackfillSecretFlags";
	const log = logger.child({ service: SERVICE_NAME });

	try {
		log.info("Starting secret flag backfill");

		const modified = {
			proxyPasswords: await backfillFlag(ProxyModel.collection, "password", "passwordSet"),
			pagespeedKeys: await backfillFlag(AppSettingsModel.collection, "pagespeedApiKey", "pagespeedKeySet"),
			emailPasswords: await backfillFlag(AppSettingsModel.collection, "systemEmailPassword", "emailPasswordSet"),
			accessTokens: await backfillFlag(NotificationModel.collection, "accessToken", "accessTokenSet"),
			webhookUrls: await backfillFlag(NotificationModel.collection, "webhookUrl", "webhookUrlSet"),
			topics: await backfillFlag(NotificationModel.collection, "topic", "topicSet"),
		};

		log.info(modified, "Backfilled secret flags");
	} catch (error) {
		log.error({ err: error }, "Error backfilling secret flags");
		throw error;
	}
}
