import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import mongoose from "mongoose";
import type { Document } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server";
import { recomputeResponseTimeFromTimings } from "../../src/db/migration/0009_recomputeResponseTimeFromTimings.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";

const CHECKS = "checks";
const BACKUP = "checks_backup_response_time";
const LATE = "checks_late_response_time";
const FAILED = "checks_response_time_migration_failed";
const START = Date.UTC(2026, 0, 1);
const TOTAL = 2500; // more than two write batches

const logger = createMockLogger();
let mongod: MongoMemoryServer;

const db = () => mongoose.connection.db!;
const names = async () => (await db().listCollections().toArray()).map((c) => c.name);
const count = (name: string) => db().collection(name).countDocuments();

// Old checks store the time to first byte as responseTime, the migration replaces it with the total
const oldCheck = (i: number): Document => ({
	createdAt: new Date(START + i * 60_000),
	metadata: { monitorId: "m1", teamId: "t1", type: "http" },
	seq: i,
	responseTime: 10,
	timings: { phases: { firstByte: 10, total: 100 + i } },
});
const range = (from: number, to: number) => Array.from({ length: to - from }, (_, k) => oldCheck(from + k));

const createChecks = () => db().createCollection(CHECKS, { timeseries: { timeField: "createdAt", metaField: "metadata", granularity: "seconds" } });

const expectMigrated = async (total: number) => {
	const checks = await db().collection(CHECKS).find().sort({ seq: 1 }).toArray();
	expect(checks.map((c) => c.seq)).toEqual(Array.from({ length: total }, (_, i) => i));
	expect(checks.every((c) => c.responseTime === 100 + c.seq)).toBe(true);
	const [info] = await db().listCollections({ name: CHECKS }).toArray();
	expect(info?.type).toBe("timeseries");
};

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
}, 120_000);

afterAll(async () => {
	await mongoose.disconnect();
	await mongod.stop();
});

beforeEach(async () => {
	await db().dropDatabase();
	await createChecks();
});

describe("0009 recomputeResponseTimeFromTimings", () => {
	it("rewrites responseTime and keeps the backup", async () => {
		await db().collection(CHECKS).insertMany(range(0, TOTAL));

		await recomputeResponseTimeFromTimings(logger);

		await expectMigrated(TOTAL);
		expect(await count(BACKUP)).toBe(TOTAL);
	});

	it("does nothing when no check has timings", async () => {
		const { timings, ...check } = oldCheck(0);
		void timings;
		await db().collection(CHECKS).insertOne(check);

		await recomputeResponseTimeFromTimings(logger);

		expect((await db().collection(CHECKS).findOne())?.responseTime).toBe(10);
		expect(await names()).not.toContain(BACKUP);
	});

	describe("after being killed partway", () => {
		it("resumes when only some checks were copied back", async () => {
			await db().collection(BACKUP).insertMany(range(0, TOTAL));
			await db()
				.collection(CHECKS)
				.insertMany(range(0, 1000).map((c) => ({ ...c, responseTime: 100 + c.seq })));

			await recomputeResponseTimeFromTimings(logger);

			await expectMigrated(TOTAL);
			expect(await count(BACKUP)).toBe(TOTAL);
		});

		it("restores the checks when it stopped before copying any back", async () => {
			await db().collection(BACKUP).insertMany(range(0, TOTAL));

			await recomputeResponseTimeFromTimings(logger);

			await expectMigrated(TOTAL);
		});

		it("restores the checks when the collection was dropped but not recreated", async () => {
			await db().collection(BACKUP).insertMany(range(0, TOTAL));
			await db().collection(CHECKS).drop();

			await recomputeResponseTimeFromTimings(logger);

			await expectMigrated(TOTAL);
		});

		it("keeps checks written after the backup was taken", async () => {
			await db().collection(CHECKS).insertMany(range(0, TOTAL));
			await db()
				.collection(BACKUP)
				.insertMany(range(0, TOTAL - 10));

			await recomputeResponseTimeFromTimings(logger);

			await expectMigrated(TOTAL);
			expect(await names()).not.toContain(LATE);
		});

		it("finishes saving newer checks when that step was interrupted too", async () => {
			await db().collection(CHECKS).insertMany(range(0, TOTAL));
			const late = await db()
				.collection(CHECKS)
				.find({ seq: { $gte: TOTAL - 10 } })
				.toArray();
			await db().collection(LATE).insertMany(late);
			// The newest one was already saved, so the backup alone no longer shows what is missing
			await db()
				.collection(BACKUP)
				.insertMany([...range(0, TOTAL - 10), ...late.filter((c) => c.seq === TOTAL - 1)]);

			await recomputeResponseTimeFromTimings(logger);

			await expectMigrated(TOTAL);
			expect(await names()).not.toContain(LATE);
		});

		it("records invalid checks only once", async () => {
			const { createdAt, ...invalid } = oldCheck(0);
			void createdAt;
			await db()
				.collection(BACKUP)
				.insertMany([...range(0, 5), invalid]);
			await db().collection(FAILED).insertOne({ originalDoc: invalid, reason: "Missing createdAt (required timeField)" });

			await recomputeResponseTimeFromTimings(logger);

			await expectMigrated(5);
			expect(await count(FAILED)).toBe(1);
		});

		it("changes nothing when the backup is missing older checks", async () => {
			await db().collection(CHECKS).insertMany(range(0, 20));
			await db().collection(BACKUP).insertMany(range(10, 20));

			await expect(recomputeResponseTimeFromTimings(logger)).rejects.toThrow("does not match");

			expect(await count(CHECKS)).toBe(20);
			expect(await count(BACKUP)).toBe(10);
		});
	});
});
