import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { withMigrationLock } from "../../src/db/migration/migrationLock.ts";
import { runMigrations } from "../../src/db/migration/index.ts";
import MigrationModel from "../../src/domain/migrations/migration.model.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";

const logger = createMockLogger();
const locks = () => mongoose.connection.db!.collection<{ _id: string; owner: string; expiresAt: Date }>("migration_locks");
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
let mongod: MongoMemoryServer;

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
}, 120_000);

afterAll(async () => {
	await mongoose.disconnect();
	await mongod.stop();
});

beforeEach(async () => {
	await locks().deleteMany({});
});

describe("withMigrationLock", () => {
	it("runs one instance at a time", async () => {
		let running = 0;
		let most = 0;
		const run = async () => {
			most = Math.max(most, ++running);
			await sleep(50);
			running--;
		};

		await Promise.all(Array.from({ length: 5 }, () => withMigrationLock(logger, run, { pollMs: 10 })));

		expect(most).toBe(1);
		expect(await locks().countDocuments()).toBe(0);
	});

	it("takes over once the lock of a killed instance expires", async () => {
		await locks().insertOne({ _id: "migrations", owner: "killed", expiresAt: new Date(Date.now() + 300) });
		const started = Date.now();

		await withMigrationLock(logger, async () => {}, { pollMs: 20 });

		expect(Date.now() - started).toBeGreaterThanOrEqual(250);
	});

	it("keeps the lock while a step runs longer than the lease", async () => {
		await withMigrationLock(
			logger,
			async (assertLockHeld) => {
				await sleep(1000);
				expect((await locks().findOne())!.expiresAt.getTime()).toBeGreaterThan(Date.now());
				await assertLockHeld();
			},
			{ leaseMs: 400 }
		);
	});

	it("stops the owner when another instance has taken over", async () => {
		const run = withMigrationLock(logger, async (assertLockHeld) => {
			await locks().updateOne({ _id: "migrations" }, { $set: { owner: "other" } });
			await assertLockHeld();
		});

		await expect(run).rejects.toThrow("lock was lost");
		expect((await locks().findOne())?.owner).toBe("other");
	});

	it("releases the lock when a migration fails", async () => {
		await expect(withMigrationLock(logger, () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
		expect(await locks().countDocuments()).toBe(0);
	});

	it("lets several instances resume the same interrupted migration", async () => {
		const db = mongoose.connection.db!;
		// 0002 is not under test, and `checks` is already a time-series collection here
		await MigrationModel.create({ name: "0002_convertChecksToTimeSeries", status: "completed" });
		await db.collection("checks_backup_response_time").insertMany(
			Array.from({ length: 2500 }, (_, i) => ({
				createdAt: new Date(Date.now() - i * 60_000),
				metadata: { monitorId: "m1", teamId: "t1", type: "http" },
				responseTime: 10,
				timings: { phases: { total: 100 } },
			}))
		);

		await Promise.all([runMigrations(logger), runMigrations(logger), runMigrations(logger)]);

		expect(await db.collection("checks").countDocuments()).toBe(2500);
		expect(await db.collection("checks").countDocuments({ responseTime: 100 })).toBe(2500);
		expect(await MigrationModel.countDocuments({ status: { $ne: "completed" } })).toBe(0);
		expect(await locks().countDocuments()).toBe(0);
	});
});
