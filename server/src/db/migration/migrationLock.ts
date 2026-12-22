import { randomUUID } from "crypto";
import mongoose from "mongoose";
import type { ILogger } from "@/utils/logger/logger.js";
import { AppError, internalError } from "@/utils/AppError.js";

const SERVICE_NAME = "MigrationLock";
const LOCK_COLLECTION = "migration_locks";
const LOCK_ID = "migrations";

interface MigrationLock {
	_id: string;
	owner: string;
	expiresAt: Date;
}

export type AssertLockHeld = () => Promise<void>;

const getLocks = () => {
	const db = mongoose.connection.db;
	if (!db) {
		throw new AppError(internalError, { message: "Database connection is not initialized", service: SERVICE_NAME });
	}
	return db.collection<MigrationLock>(LOCK_COLLECTION);
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The API and every worker run migrations at startup, this lets one of them run at a time while the others wait.
 * The lock expires if its owner is killed. Expiry uses the database clock, so clock drift between hosts doesn't matter.
 */
export const withMigrationLock = async (
	logger: ILogger,
	run: (assertLockHeld: AssertLockHeld) => Promise<void>,
	{ leaseMs = 60_000, pollMs = 1_000 } = {}
): Promise<void> => {
	const log = logger.child({ service: SERVICE_NAME });
	const locks = getLocks();
	const owner = randomUUID();
	const leaseEnd = { $add: ["$$NOW", leaseMs] };
	const isFree = { $lte: [{ $ifNull: ["$expiresAt", new Date(0)] }, "$$NOW"] };

	const acquire = async () => {
		const lock = await locks.findOneAndUpdate(
			{ _id: LOCK_ID },
			[{ $set: { owner: { $cond: [isFree, owner, "$owner"] }, expiresAt: { $cond: [isFree, leaseEnd, "$expiresAt"] } } }],
			{ upsert: true, returnDocument: "after" }
		);
		return lock?.owner === owner;
	};

	const assertLockHeld = async () => {
		const result = await locks.updateOne({ _id: LOCK_ID, owner }, [{ $set: { expiresAt: leaseEnd } }]);
		if (result.matchedCount === 0) {
			throw new AppError(internalError, { message: "Migration lock was lost to another instance", service: SERVICE_NAME });
		}
	};

	let waiting = false;
	while (!(await acquire())) {
		if (!waiting) {
			log.info("Another instance is running migrations, waiting for it to finish");
			waiting = true;
		}
		await sleep(pollMs);
	}

	// Keeps the lock during single long operations, such as copying a large collection
	const renewal = setInterval(() => {
		assertLockHeld().catch((error: unknown) => log.warn({ err: error }, "Could not renew the migration lock"));
	}, leaseMs / 4);

	try {
		await run(assertLockHeld);
	} finally {
		clearInterval(renewal);
		await locks.deleteOne({ _id: LOCK_ID, owner }).catch((error: unknown) => {
			log.warn({ err: error }, "Could not release the migration lock, it will expire on its own");
		});
	}
};
