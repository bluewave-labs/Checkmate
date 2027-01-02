import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { CheckModel } from "../../src/domain/checks/check.model.ts";
import { CheckRollupModel } from "../../src/domain/check-rollups/check-rollup.model.ts";
import MongoCheckRollupsRepository from "../../src/domain/check-rollups/check-rollup.repository.mongo.ts";

let mongod: MongoMemoryServer;

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
	await CheckModel.createCollection();
	await CheckRollupModel.init();
}, 120_000);

afterAll(async () => {
	await mongoose.disconnect();
	await mongod.stop();
});

beforeEach(async () => {
	await CheckModel.deleteMany({});
	await CheckRollupModel.deleteMany({});
});

const TEAM_ID = new mongoose.Types.ObjectId();
const MONITOR_ID = new mongoose.Types.ObjectId();
const OTHER_MONITOR_ID = new mongoose.Types.ObjectId();

const DAY_START = new Date("2026-03-10T00:00:00.000Z");
const at = (minutes: number) => new Date(DAY_START.getTime() + minutes * 60_000);
const day = (days: number, minutes = 0) => at(days * 24 * 60 + minutes);

const summary = (running: number, total: number, unhealthy = 0) => ({
	containerSummary: { running, total, stopped: total - running, unhealthy },
});

const seedCheck = (overrides: Record<string, unknown> = {}, metadata: Record<string, unknown> = {}) =>
	CheckModel.collection.insertOne({
		metadata: { monitorId: MONITOR_ID, teamId: TEAM_ID, type: "docker", ...metadata },
		status: true,
		responseTime: 100,
		createdAt: at(1),
		...overrides,
	});

const findRows = (monitorId = MONITOR_ID) => CheckRollupModel.find({ monitorId }).sort({ bucketStart: 1 }).lean();

describe("MongoCheckRollupsRepository.rollUp docker block", () => {
	it("writes the sum and the count of the running, total and unhealthy containers for the day", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck({ ...summary(3, 5, 1), createdAt: at(1) });
		await seedCheck({ ...summary(5, 5, 0), createdAt: at(600) });

		await repo.rollUp(day(0), day(1));

		const [row] = await findRows();
		expect(row).toMatchObject({ type: "docker", totalChecks: 2, upChecks: 2 });
		expect(row?.docker).toEqual({
			running: { sum: 8, count: 2 },
			total: { sum: 10, count: 2 },
			unhealthy: { sum: 1, count: 2 },
		});
	});

	it("writes one block per monitor per day", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck({ ...summary(1, 2), createdAt: day(0, 1) });
		await seedCheck({ ...summary(2, 2), createdAt: day(1, 1) });
		await seedCheck({ ...summary(7, 9), createdAt: day(0, 5) }, { monitorId: OTHER_MONITOR_ID });

		await repo.rollUp(day(0), day(2));

		const rows = await findRows();
		expect(rows.map((row) => [row.bucketStart.toISOString(), row.docker?.running])).toEqual([
			["2026-03-10T00:00:00.000Z", { sum: 1, count: 1 }],
			["2026-03-11T00:00:00.000Z", { sum: 2, count: 1 }],
		]);
		expect((await findRows(OTHER_MONITOR_ID))[0]?.docker?.running).toEqual({ sum: 7, count: 1 });
	});

	it("counts a check without a container summary in the core fields and leaves it out of the block", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck(summary(4, 4));
		await seedCheck({ status: false, responseTime: 5000 });

		await repo.rollUp(day(0), day(1));

		const [row] = await findRows();
		expect(row).toMatchObject({ totalChecks: 2, upChecks: 1, downChecks: 1 });
		expect(row?.docker?.running).toEqual({ sum: 4, count: 1 });
		expect(row?.docker?.total).toEqual({ sum: 4, count: 1 });
	});

	it("keeps degraded checks out of the block", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck(summary(4, 4));
		await seedCheck({ ...summary(0, 4, 4), egressStatus: "degraded" });

		await repo.rollUp(day(0), day(1));

		const [row] = await findRows();
		expect(row).toMatchObject({ totalChecks: 1, degradedChecks: 1 });
		expect(row?.docker?.running).toEqual({ sum: 4, count: 1 });
		expect(row?.docker?.unhealthy).toEqual({ sum: 0, count: 1 });
	});

	it.each(["http", "hardware", "pagespeed"])("writes no docker block for a %s monitor", async (type) => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck(summary(4, 4), { type });

		await repo.rollUp(day(0), day(1));

		const [row] = await findRows();
		expect(row).toMatchObject({ type, totalChecks: 1 });
		expect(row).not.toHaveProperty("docker");
	});

	it("is idempotent and picks up checks added since the last run", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck(summary(4, 4));
		await repo.rollUp(day(0), day(1));
		await repo.rollUp(day(0), day(1));

		await seedCheck({ ...summary(2, 4), createdAt: at(5) });
		await repo.rollUp(day(0), day(1));

		const rows = await findRows();
		expect(rows).toHaveLength(1);
		expect(rows[0]?.docker?.running).toEqual({ sum: 6, count: 2 });
	});

	it("keeps other keys of the block when it writes the summary again", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck(summary(4, 4));
		await repo.rollUp(day(0), day(1));
		await CheckRollupModel.collection.updateOne({ monitorId: MONITOR_ID }, { $set: { "docker.containers": [{ name: "web" }] } });

		await seedCheck({ ...summary(2, 4), createdAt: at(5) });
		await repo.rollUp(day(0), day(1));

		const row = await CheckRollupModel.collection.findOne({ monitorId: MONITOR_ID });
		expect(row?.docker?.running).toEqual({ sum: 6, count: 2 });
		expect(row?.docker?.containers).toEqual([{ name: "web" }]);
	});
});
