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

const scores = (performance: number | null, accessibility = 90, bestPractices = 80, seo = 70) => ({
	performance,
	accessibility,
	bestPractices,
	seo,
});

const seedCheck = (overrides: Record<string, unknown> = {}, metadata: Record<string, unknown> = {}) =>
	CheckModel.collection.insertOne({
		metadata: { monitorId: MONITOR_ID, teamId: TEAM_ID, type: "pagespeed", ...metadata },
		status: true,
		responseTime: 100,
		createdAt: at(1),
		...overrides,
	});

const findRows = (monitorId = MONITOR_ID) => CheckRollupModel.find({ monitorId }).sort({ bucketStart: 1 }).lean();

describe("MongoCheckRollupsRepository.rollUp pagespeed block", () => {
	it("writes the sum and the count of each score for the day", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck({ ...scores(50, 90, 80, 70), createdAt: at(1) });
		await seedCheck({ ...scores(70, 100, 60, 90), createdAt: at(600) });

		await repo.rollUp(day(0), day(1));

		const [row] = await findRows();
		expect(row).toMatchObject({ type: "pagespeed", totalChecks: 2 });
		expect(row?.pagespeed).toEqual({
			performance: { sum: 120, count: 2 },
			accessibility: { sum: 190, count: 2 },
			bestPractices: { sum: 140, count: 2 },
			seo: { sum: 160, count: 2 },
		});
	});

	it("writes one block per monitor per day", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck({ ...scores(50), createdAt: day(0, 1) });
		await seedCheck({ ...scores(70), createdAt: day(1, 1) });
		await seedCheck({ ...scores(10), createdAt: day(0, 5) }, { monitorId: OTHER_MONITOR_ID });

		await repo.rollUp(day(0), day(2));

		const rows = await findRows();
		expect(rows.map((row) => [row.bucketStart.toISOString(), row.pagespeed?.performance])).toEqual([
			["2026-03-10T00:00:00.000Z", { sum: 50, count: 1 }],
			["2026-03-11T00:00:00.000Z", { sum: 70, count: 1 }],
		]);
		expect((await findRows(OTHER_MONITOR_ID))[0]?.pagespeed?.performance).toEqual({ sum: 10, count: 1 });
	});

	it("leaves a score that is missing or not a number out of its sum and its count", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck(scores(60));
		await seedCheck(scores(null));
		await seedCheck({ status: false, responseTime: 5000 });

		await repo.rollUp(day(0), day(1));

		const [row] = await findRows();
		expect(row?.totalChecks).toBe(3);
		expect(row?.pagespeed?.performance).toEqual({ sum: 60, count: 1 });
		expect(row?.pagespeed?.accessibility).toEqual({ sum: 180, count: 2 });
	});

	it("keeps degraded checks out of the block", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck(scores(60));
		await seedCheck({ ...scores(0, 0, 0, 0), egressStatus: "degraded" });

		await repo.rollUp(day(0), day(1));

		const [row] = await findRows();
		expect(row).toMatchObject({ totalChecks: 1, degradedChecks: 1 });
		expect(row?.pagespeed?.performance).toEqual({ sum: 60, count: 1 });
		expect(row?.pagespeed?.seo).toEqual({ sum: 70, count: 1 });
	});

	it.each(["http", "hardware", "docker"])("writes no pagespeed block for a %s monitor", async (type) => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck(scores(60), { type });

		await repo.rollUp(day(0), day(1));

		const [row] = await findRows();
		expect(row).toMatchObject({ type, totalChecks: 1 });
		expect(row).not.toHaveProperty("pagespeed");
	});

	it("is idempotent and picks up checks added since the last run", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck(scores(60));
		await repo.rollUp(day(0), day(1));
		await repo.rollUp(day(0), day(1));

		await seedCheck({ ...scores(80), createdAt: at(5) });
		await repo.rollUp(day(0), day(1));

		const rows = await findRows();
		expect(rows).toHaveLength(1);
		expect(rows[0]?.pagespeed?.performance).toEqual({ sum: 140, count: 2 });
	});

	it("keeps the core fields and the block when the day is rolled up again", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck({ ...scores(60), responseTime: 300 });
		await repo.rollUp(day(0), day(1));

		await repo.rollUp(day(0), day(1));

		const [row] = await findRows();
		expect(row).toMatchObject({ totalChecks: 1, upChecks: 1, responseTimeSum: 300 });
		expect(row?.pagespeed?.performance).toEqual({ sum: 60, count: 1 });
	});
});
