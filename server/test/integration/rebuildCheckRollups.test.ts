import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { rebuildCheckRollups } from "../../src/db/migration/0015_rebuildCheckRollups.ts";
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

describe("0015_rebuildCheckRollups", () => {
	it("deletes every rollup row, with or without the pagespeed and docker blocks", async () => {
		await seedRow("2026-03-10T00:00:00.000Z", { type: "pagespeed" });
		await seedRow("2026-03-11T00:00:00.000Z", { type: "pagespeed", pagespeed: { performance: { sum: 90, count: 1 } } });
		await seedRow("2026-03-12T00:00:00.000Z", { type: "docker", docker: { running: { sum: 2, count: 1 } } });

		await rebuildCheckRollups(logger);

		expect(await CheckRollupModel.countDocuments()).toBe(0);
	});

	it("does nothing on an empty collection and can run twice", async () => {
		await rebuildCheckRollups(logger);
		await rebuildCheckRollups(logger);

		expect(await CheckRollupModel.countDocuments()).toBe(0);
	});
});
