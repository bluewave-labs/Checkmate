import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { CheckRollupModel } from "../../src/domain/check-rollups/check-rollup.model.ts";
import { setRollupBucketMinutes } from "../../src/db/migration/0015_setRollupBucketMinutes.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";

const logger = createMockLogger();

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
	await CheckRollupModel.collection.deleteMany({});
});

const MONITOR_ID = new mongoose.Types.ObjectId();
const row = (minute: number, extra: Record<string, unknown> = {}) => ({
	monitorId: MONITOR_ID,
	teamId: new mongoose.Types.ObjectId(),
	type: "http",
	bucketStart: new Date(Date.UTC(2026, 2, 10, 10, minute)),
	totalChecks: 15,
	...extra,
});

describe("0015_setRollupBucketMinutes", () => {
	it("marks rows written before the field existed as 15-minute rows", async () => {
		await CheckRollupModel.collection.insertMany([row(0), row(15)]);

		await setRollupBucketMinutes(logger);

		const rows = await CheckRollupModel.collection.find().toArray();
		expect(rows.map((entry) => entry.bucketMinutes)).toEqual([15, 15]);
		expect(rows.map((entry) => entry.totalChecks)).toEqual([15, 15]);
	});

	it("leaves rows that already have a size alone", async () => {
		await CheckRollupModel.collection.insertMany([row(0, { bucketMinutes: 1440 }), row(15, { bucketMinutes: 15 }), row(30)]);

		await setRollupBucketMinutes(logger);

		const rows = await CheckRollupModel.collection.find().sort({ bucketStart: 1 }).toArray();
		expect(rows.map((entry) => entry.bucketMinutes)).toEqual([1440, 15, 15]);
	});

	it("does nothing on a database with no rollup rows, and can run twice", async () => {
		await setRollupBucketMinutes(logger);
		await setRollupBucketMinutes(logger);

		expect(await CheckRollupModel.collection.countDocuments()).toBe(0);
	});
});
