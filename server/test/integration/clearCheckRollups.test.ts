import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { clearCheckRollups } from "../../src/db/migration/0014_clearCheckRollups.ts";
import { CheckRollupModel } from "../../src/domain/check-rollups/check-rollup.model.ts";

let mongod: MongoMemoryServer;

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
	await CheckRollupModel.init();
}, 120_000);

afterAll(async () => {
	await mongoose.disconnect();
	await mongod.stop();
});

beforeEach(async () => {
	await CheckRollupModel.deleteMany({});
});

const logger = {
	child: jest.fn().mockReturnThis(),
	info: jest.fn(),
	error: jest.fn(),
} as any;

const MONITOR_ID = new mongoose.Types.ObjectId();
const TEAM_ID = new mongoose.Types.ObjectId();

const seedRow = (bucketStart: string, extra: Record<string, unknown> = {}) =>
	CheckRollupModel.collection.insertOne({
		monitorId: MONITOR_ID,
		teamId: TEAM_ID,
		type: "http",
		bucketStart: new Date(bucketStart),
		totalChecks: 15,
		upChecks: 15,
		updatedAt: new Date(),
		...extra,
	});

describe("0014_clearCheckRollups", () => {
	it("deletes every rollup row, whatever its bucket", async () => {
		await seedRow("2026-03-10T00:00:00.000Z");
		await seedRow("2026-03-10T10:15:00.000Z");
		await seedRow("2026-03-10T10:30:00.000Z", { bucketMinutes: 15 });

		await clearCheckRollups(logger);

		expect(await CheckRollupModel.countDocuments()).toBe(0);
	});

	it("does nothing on an empty collection and can run twice", async () => {
		await clearCheckRollups(logger);
		await clearCheckRollups(logger);

		expect(await CheckRollupModel.countDocuments()).toBe(0);
	});
});
