import { MonitorModel } from "../../domain/monitors/monitor.model.js";
import type { ILogger } from "@/utils/logger/logger.js";

const HTTP_PREFIX_LENGTH = "http://".length;
const HTTPS_PREFIX_LENGTH = "https://".length;

const withoutPrefix = (length: number) => ({ $substrCP: ["$url", length, { $strLenCP: "$url" }] });

export async function migrateGrpcMonitorTlsUrls(logger: ILogger): Promise<void> {
	const SERVICE_NAME = "Migration:MigrateGrpcMonitorTlsUrls";
	const log = logger.child({ service: SERVICE_NAME });

	try {
		log.info("Starting gRPC monitor TLS url migration");

		const plaintext = await MonitorModel.updateMany(
			{ type: "grpc", ignoreTlsErrors: { $ne: true }, url: /^https:\/\// },
			[{ $set: { url: withoutPrefix(HTTPS_PREFIX_LENGTH) } }],
			{ timestamps: false }
		);
		const fromHttp = await MonitorModel.updateMany(
			{ type: "grpc", ignoreTlsErrors: true, url: /^http:\/\// },
			[{ $set: { url: { $concat: ["https://", withoutPrefix(HTTP_PREFIX_LENGTH)] } } }],
			{ timestamps: false }
		);
		const fromBareHost = await MonitorModel.updateMany(
			{ type: "grpc", ignoreTlsErrors: true, url: { $not: /^https:\/\// } },
			[{ $set: { url: { $concat: ["https://", "$url"] } } }],
			{ timestamps: false }
		);

		log.info(
			{ plaintext: plaintext.modifiedCount, tls: fromHttp.modifiedCount + fromBareHost.modifiedCount },
			"Migrated gRPC monitor urls so the scheme selects TLS"
		);
	} catch (error) {
		log.error({ err: error }, "Error migrating gRPC monitor TLS urls");
		throw error;
	}
}
