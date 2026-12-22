import mongoose from "mongoose";
import type { Document } from "mongodb";
import type { ILogger } from "@/utils/logger/logger.js";
import type { AssertLockHeld } from "@/db/migration/migrationLock.js";
import { AppError, internalError } from "@/utils/AppError.js";

const SERVICE_NAME = "Migration:RecomputeResponseTimeFromTimings";
const CHECKS_COLLECTION = "checks";
const BACKUP_COLLECTION = "checks_backup_response_time";
const LATE_CHECKS_COLLECTION = "checks_late_response_time";
const FAILED_DOCS_COLLECTION = "checks_response_time_migration_failed";
const BATCH_SIZE = 1000;
const NAMESPACE_EXISTS_CODE = 48;

interface MigrationStats {
	totalSource: number;
	totalMigrated: number;
	totalFailed: number;
}

const getDb = () => {
	const db = mongoose.connection.db;
	if (!db) {
		throw new AppError(internalError, { message: "Database connection is not initialized", service: SERVICE_NAME });
	}
	return db;
};

// `checks` is a time-series collection (0002): measurement fields cannot be updated in place,
// so recomputing responseTime requires a backup → drop → recreate → re-insert rewrite.
const createTimeSeriesCollection = async () => {
	const db = getDb();
	const existing = await db.listCollections({ name: CHECKS_COLLECTION }).toArray();
	if (existing.length === 0) {
		try {
			await db.createCollection(CHECKS_COLLECTION, {
				timeseries: {
					timeField: "createdAt",
					metaField: "metadata",
					granularity: "seconds",
				},
			});
		} catch (error) {
			// Mongoose's autoCreate can create `checks` concurrently with this migration
			if ((error as { code?: number })?.code !== NAMESPACE_EXISTS_CODE) {
				throw error;
			}
		}
	}

	await db
		.collection(CHECKS_COLLECTION)
		.createIndexes([
			{ key: { createdAt: 1 } },
			{ key: { "metadata.monitorId": 1, createdAt: 1 } },
			{ key: { "metadata.monitorId": 1, createdAt: -1 } },
			{ key: { "metadata.teamId": 1, createdAt: -1 } },
			{ key: { "metadata.monitorId": 1, "metadata.type": 1, createdAt: -1 } },
			{ key: { "metadata.teamId": 1, status: 1, createdAt: -1 } },
		]);
};

const stripId = (doc: Document): Document => {
	const { _id, ...rest } = doc;
	void _id;
	return rest;
};

const recomputeResponseTime = (doc: Document): Document => {
	const rest = stripId(doc);
	const total = doc.timings?.phases?.total;
	if (typeof total === "number") {
		rest.responseTime = total;
	}
	return rest;
};

const storeFailedDocument = async (doc: Document, reason: string) => {
	const db = getDb();
	await db.collection(FAILED_DOCS_COLLECTION).insertOne({
		originalDoc: doc,
		reason,
		failedAt: new Date(),
	});
};

const streamBackupIntoChecks = async (
	transform: (doc: Document) => Document,
	collectFailures: boolean,
	assertLockHeld: AssertLockHeld
): Promise<MigrationStats> => {
	const db = getDb();
	const source = db.collection(BACKUP_COLLECTION);
	const target = db.collection(CHECKS_COLLECTION);

	const stats: MigrationStats = {
		totalSource: await source.countDocuments(),
		totalMigrated: 0,
		totalFailed: 0,
	};

	const cursor = source.find();
	// Derive the op type from the exact bulkWrite we call so it matches whichever `mongodb` copy
	// Mongoose resolves (see 0002 for the nested-node_modules background)
	type BulkOp = Parameters<typeof target.bulkWrite>[0][number];
	const operations: BulkOp[] = [];
	const invalidDocs: Document[] = [];

	while (await cursor.hasNext()) {
		const doc = await cursor.next();
		if (!doc) {
			continue;
		}

		// Time-series inserts reject documents without the timeField
		if (!doc.createdAt) {
			invalidDocs.push(doc);
			continue;
		}

		operations.push({ insertOne: { document: transform(doc) } });

		if (operations.length >= BATCH_SIZE) {
			await assertLockHeld();
			const result = await target.bulkWrite(operations, { ordered: false });
			stats.totalMigrated += result.insertedCount;
			operations.length = 0;
		}
	}

	if (operations.length) {
		await assertLockHeld();
		const result = await target.bulkWrite(operations, { ordered: false });
		stats.totalMigrated += result.insertedCount;
	}

	if (collectFailures) {
		// An interrupted attempt may already have recorded these
		await db.collection(FAILED_DOCS_COLLECTION).deleteMany({});
		for (const doc of invalidDocs) {
			await storeFailedDocument(doc, "Missing createdAt (required timeField)");
			stats.totalFailed++;
		}
	} else {
		stats.totalFailed = invalidDocs.length;
	}

	await cursor.close();

	return stats;
};

// Restore cannot be a simple rename like 0002's: $out produced a standard collection, and
// renaming it to `checks` would silently lose the time-series type. Rebuild and re-insert instead.
const restoreFromBackup = async (assertLockHeld: AssertLockHeld) => {
	await assertLockHeld();
	const db = getDb();
	const backupExists = await db.listCollections({ name: BACKUP_COLLECTION }).toArray();
	if (backupExists.length === 0) {
		throw new AppError(internalError, {
			message: "Cannot restore: backup collection does not exist",
			service: SERVICE_NAME,
		});
	}

	const checksExists = await db.listCollections({ name: CHECKS_COLLECTION }).toArray();
	if (checksExists.length > 0) {
		await db.collection(CHECKS_COLLECTION).drop();
	}

	await createTimeSeriesCollection();
	await streamBackupIntoChecks(stripId, false, assertLockHeld);
};

const collectionExists = async (name: string) => (await getDb().listCollections({ name }).toArray()).length > 0;

const moveLateChecksIntoBackup = async () => {
	const late = getDb().collection(LATE_CHECKS_COLLECTION);
	await late.aggregate([{ $merge: { into: BACKUP_COLLECTION, on: "_id", whenMatched: "keepExisting", whenNotMatched: "insert" } }]).toArray();
	await late.drop();
};

// $out only creates the backup once it is complete, so an existing backup is always a full copy from an
// earlier attempt. `checks` may be partial, but can also hold checks written since. Save those to the backup
// before `checks` is rebuilt. They go through their own collection so that this step can be interrupted too.
const prepareBackupForResume = async () => {
	const db = getDb();
	if (await collectionExists(LATE_CHECKS_COLLECTION)) {
		await moveLateChecksIntoBackup();
	}
	if (!(await collectionExists(CHECKS_COLLECTION))) {
		return;
	}

	const checks = db.collection(CHECKS_COLLECTION);
	const backup = db.collection(BACKUP_COLLECTION);
	const newest = await backup
		.find({ createdAt: { $type: "date" } })
		.sort({ createdAt: -1 })
		.limit(1)
		.next();
	const backupEnd: Date = newest?.createdAt ?? new Date(0);

	const coveredChecks = await checks.countDocuments({ createdAt: { $lte: backupEnd } });
	if (coveredChecks > (await backup.countDocuments())) {
		throw new AppError(internalError, {
			message:
				`Backup collection "${BACKUP_COLLECTION}" does not match "${CHECKS_COLLECTION}": it holds fewer checks for the same period. ` +
				`Nothing was changed. Keep a copy of both collections before removing either one.`,
			service: SERVICE_NAME,
		});
	}

	await checks.aggregate([{ $match: { createdAt: { $gt: backupEnd } } }, { $out: LATE_CHECKS_COLLECTION }]).toArray();
	await moveLateChecksIntoBackup();
};

export async function recomputeResponseTimeFromTimings(logger: ILogger, assertLockHeld: AssertLockHeld = async () => {}): Promise<void> {
	const log = logger.child({ service: SERVICE_NAME });
	const db = getDb();

	// Look for a backup first: after an interrupted attempt `checks` can be empty or missing, which looks like a fresh install
	if (await collectionExists(BACKUP_COLLECTION)) {
		log.warn({ backupCollection: BACKUP_COLLECTION }, "Found a backup from an interrupted attempt, resuming from it");
		await prepareBackupForResume();
	} else {
		if (!(await collectionExists(CHECKS_COLLECTION))) {
			log.info("No checks collection, nothing to migrate");
			return;
		}

		// Fresh installs and non-HTTP-only deployments have no stored timings — skip the rewrite entirely
		const needsMigration = await db.collection(CHECKS_COLLECTION).countDocuments({ "timings.phases.total": { $exists: true } }, { limit: 1 });
		if (needsMigration === 0) {
			log.info("No checks with timings.phases.total, nothing to migrate");
			return;
		}

		await db
			.collection(CHECKS_COLLECTION)
			.aggregate([{ $match: {} }, { $out: BACKUP_COLLECTION }])
			.toArray();
	}

	await assertLockHeld();
	if (await collectionExists(CHECKS_COLLECTION)) {
		await db.collection(CHECKS_COLLECTION).drop();
	}

	try {
		await createTimeSeriesCollection();
		const stats = await streamBackupIntoChecks(recomputeResponseTime, true, assertLockHeld);
		log.info(
			{
				totalMigrated: stats.totalMigrated,
				totalSource: stats.totalSource,
				totalFailed: stats.totalFailed,
				failedDocsCollection: FAILED_DOCS_COLLECTION,
				backupCollection: BACKUP_COLLECTION,
			},
			"Migrated checks; failures stored and backup retained"
		);
	} catch (error) {
		try {
			await restoreFromBackup(assertLockHeld);
			log.error("Migration failed, checks restored from backup");
		} catch (restoreError) {
			log.error(
				{ err: restoreError, backupCollection: BACKUP_COLLECTION },
				"Migration failed AND rollback failed, original data is preserved in the backup collection"
			);
		}
		throw error;
	}
}
