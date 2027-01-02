import { migrateStatusWindowThreshold } from "./0001_migrateStatusWindowThreshold.js";
import { convertChecksToTimeSeries } from "./0002_convertChecksToTimeSeries.js";
import { cleanupDuplicateMonitorStats } from "./0003_cleanupDuplicateMonitorStats.js";
import { fixInfrastructureThresholds } from "./0004_fixInfrastructureThresholds.js";
import MigrationModel from "../../domain/migrations/migration.model.js";
import { migrateStatusPageTypeToArray } from "./0005_migrateStatusPageTypeToArray.js";
import { cleanupDuplicateMonitorStatsForUniqueIndex } from "./0006_cleanupDuplicateMonitorStatsForUniqueIndex.js";
import { migrateMaintenanceWindowMonitorIdToArray } from "./0007_migrateMaintenanceWindowMonitorIdToArray.js";
import { backfillMonitorLastEvaluatedAt } from "./0008_backfillMonitorLastEvaluatedAt.js";
import { recomputeResponseTimeFromTimings } from "./0009_recomputeResponseTimeFromTimings.js";
import { slimRecentChecks } from "./0010_slimRecentChecks.js";
import { backfillMonitorProxyMode } from "./0011_backfillMonitorProxyMode.js";
import { migrateDockerMonitorUrls } from "./0012_migrateDockerMonitorUrls.js";
import { backfillStatusPageTimezone } from "./0013_backfillStatusPageTimezone.js";
import { clearCheckRollups } from "./0014_clearCheckRollups.js";
import { rebuildCheckRollups } from "./0015_rebuildCheckRollups.js";
import { backfillMonitorSecretSet } from "./0016_backfillMonitorSecretSet.js";
import { backfillUserNotificationsSeenAt } from "./0017_backfillUserNotificationsSeenAt.js";
import { splitNotificationAddress } from "./0018_splitNotificationAddress.js";
import { backfillSecretFlags } from "@/db/migration/0019_backfillSecretFlags.js";
import { backfillApiKeyRole } from "@/db/migration/0020_backfillApiKeyRole.js";
import { migrateGrpcMonitorTlsUrls } from "@/db/migration/0021_migrateGrpcMonitorTlsUrls.js";

import { withMigrationLock, type AssertLockHeld } from "@/db/migration/migrationLock.js";
import type { ILogger } from "@/utils/logger/logger.js";

type MigrationEntry = {
	name: string;
	execute: (logger: ILogger, assertLockHeld: AssertLockHeld) => Promise<void>;
};

const migrations: MigrationEntry[] = [
	{ name: "0001_migrateStatusWindowThreshold", execute: migrateStatusWindowThreshold },
	{ name: "0002_convertChecksToTimeSeries", execute: convertChecksToTimeSeries },
	{ name: "0003_cleanupDuplicateMonitorStats", execute: cleanupDuplicateMonitorStats },
	{ name: "0004_fixInfrastructureThresholds", execute: fixInfrastructureThresholds },
	{ name: "0005_migrateStatusPageTypeToArray", execute: migrateStatusPageTypeToArray },
	{ name: "0006_cleanupDuplicateMonitorStatsForUniqueIndex", execute: cleanupDuplicateMonitorStatsForUniqueIndex },
	{ name: "0007_migrateMaintenanceWindowMonitorIdToArray", execute: migrateMaintenanceWindowMonitorIdToArray },
	{ name: "0008_backfillMonitorLastEvaluatedAt", execute: backfillMonitorLastEvaluatedAt },
	{ name: "0009_recomputeResponseTimeFromTimings", execute: recomputeResponseTimeFromTimings },
	{ name: "0010_slimRecentChecks", execute: slimRecentChecks },
	{ name: "0011_backfillMonitorProxyMode", execute: backfillMonitorProxyMode },
	{ name: "0012_migrateDockerMonitorUrls", execute: migrateDockerMonitorUrls },
	{ name: "0013_backfillStatusPageTimezone", execute: backfillStatusPageTimezone },
	{ name: "0014_clearCheckRollups", execute: clearCheckRollups },
	{ name: "0015_rebuildCheckRollups", execute: rebuildCheckRollups },
	{ name: "0016_backfillMonitorSecretSet", execute: backfillMonitorSecretSet },
	{ name: "0017_backfillUserNotificationsSeenAt", execute: backfillUserNotificationsSeenAt },
	{ name: "0018_splitNotificationAddress", execute: splitNotificationAddress },
	{ name: "0019_backfillSecretFlags", execute: backfillSecretFlags },
	{ name: "0020_backfillApiKeyRole", execute: backfillApiKeyRole },
	{ name: "0021_migrateGrpcMonitorTlsUrls", execute: migrateGrpcMonitorTlsUrls },
];

const runPendingMigrations = async (logger: ILogger, log: ILogger, assertLockHeld: AssertLockHeld) => {
	for (const migration of migrations) {
		const exists = await MigrationModel.findOne({ name: migration.name, status: "completed" });
		if (exists) {
			log.info({ migration: migration.name }, "Skipping migration");
			continue;
		}

		try {
			await assertLockHeld();
			await migration.execute(logger, assertLockHeld);
			await assertLockHeld();
			await MigrationModel.findOneAndUpdate(
				{ name: migration.name },
				{ status: "completed", completedAt: new Date(), error: undefined },
				{ upsert: true }
			);
			log.info({ migration: migration.name }, "Completed migration");
		} catch (error) {
			const err = error as Error;
			const stillOwner = await assertLockHeld().then(
				() => true,
				() => false
			);
			if (stillOwner) {
				await MigrationModel.findOneAndUpdate({ name: migration.name }, { status: "failed", error: err?.message }, { upsert: true });
			}
			throw error;
		}
	}
};

const runMigrations = async (logger: ILogger) => {
	const log = logger.child({ service: "Migrations" });
	try {
		log.info("Running migrations");
		await withMigrationLock(logger, (assertLockHeld) => runPendingMigrations(logger, log, assertLockHeld));
		log.info("Migrations completed");
	} catch (error) {
		log.error({ err: error }, "Migration failed");
		throw error;
	}
};

export { runMigrations };
