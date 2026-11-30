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
const OTHER_TEAM_ID = new mongoose.Types.ObjectId();
const MONITOR_ID = new mongoose.Types.ObjectId();
const OTHER_MONITOR_ID = new mongoose.Types.ObjectId();

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const DAY_START = new Date("2026-03-10T00:00:00.000Z");
const NEXT_DAY_START = new Date(DAY_START.getTime() + DAY_MS);
const at = (minutes: number) => new Date(DAY_START.getTime() + minutes * MINUTE_MS);
const PHASES = { dns: 10, tcp: 20, tls: 30, request: 8, firstByte: 40, download: 6 };

const seedCheck = (createdAt: Date, overrides: Record<string, unknown> = {}, metadata: Record<string, unknown> = {}) =>
	CheckModel.collection.insertOne({
		metadata: { monitorId: MONITOR_ID, teamId: TEAM_ID, type: "http", ...metadata },
		status: true,
		responseTime: 100,
		createdAt,
		...overrides,
	});

const rollUp = (repo: MongoCheckRollupsRepository) => repo.rollUp(new Date(DAY_START.getTime() - DAY_MS), new Date(DAY_START.getTime() + 2 * DAY_MS));
const findRows = (bucketMinutes: number, monitorId = MONITOR_ID) =>
	CheckRollupModel.find({ monitorId, bucketMinutes }).sort({ bucketStart: 1 }).lean();

describe("MongoCheckRollupsRepository.compactDay", () => {
	it("writes one daily row holding the sums of the day's 15-minute rows", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck(at(1), { responseTime: 100, timings: { start: 1, phases: PHASES } });
		await seedCheck(at(2), { status: false, responseTime: 5000 });
		await seedCheck(at(600), { responseTime: 300, timings: { start: 1, phases: PHASES } });
		await seedCheck(at(1439), { status: false, responseTime: 9000, egressStatus: "degraded" });
		await rollUp(repo);

		await repo.compactDay(DAY_START);

		const daily = await findRows(1440);
		expect(daily).toHaveLength(1);
		expect(daily[0]?.bucketStart.toISOString()).toBe("2026-03-10T00:00:00.000Z");
		expect(daily[0]).toMatchObject({
			monitorId: MONITOR_ID,
			teamId: TEAM_ID,
			type: "http",
			totalChecks: 3,
			upChecks: 2,
			downChecks: 1,
			degradedChecks: 1,
			responseTimeSum: 5400,
			responseTimeCount: 3,
			upResponseTimeSum: 400,
			upResponseTimeCount: 2,
			downResponseTimeSum: 5000,
			downResponseTimeCount: 1,
			uptime: { dnsSum: 20, tcpSum: 40, tlsSum: 60, requestSum: 16, firstByteSum: 80, downloadSum: 12 },
		});
	});

	it("deletes the day's 15-minute rows and leaves other days alone", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck(new Date(DAY_START.getTime() - MINUTE_MS));
		await seedCheck(at(1));
		await seedCheck(at(1439));
		await seedCheck(new Date(NEXT_DAY_START.getTime() + MINUTE_MS));
		await rollUp(repo);

		await repo.compactDay(DAY_START);

		const fine = await findRows(15);
		expect(fine.map((row) => row.bucketStart.toISOString())).toEqual(["2026-03-09T23:45:00.000Z", "2026-03-11T00:00:00.000Z"]);
		expect(await findRows(1440)).toHaveLength(1);
	});

	it("leaves the first 15-minute row of the following day untouched", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck(at(1), { responseTime: 250 });
		await rollUp(repo);

		await repo.compactDay(new Date(DAY_START.getTime() - DAY_MS));

		const fine = await findRows(15);
		expect(fine).toHaveLength(1);
		expect(fine[0]).toMatchObject({ totalChecks: 1, responseTimeSum: 250 });
		expect(await findRows(1440)).toHaveLength(0);
	});

	it("writes a row per monitor, each with its own team and type", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck(at(1));
		await seedCheck(at(30));
		await seedCheck(at(5), {}, { monitorId: OTHER_MONITOR_ID, teamId: OTHER_TEAM_ID, type: "pagespeed" });
		await rollUp(repo);

		await repo.compactDay(DAY_START);

		const [mine] = await findRows(1440);
		const [other] = await findRows(1440, OTHER_MONITOR_ID);
		expect(mine).toMatchObject({ totalChecks: 2, teamId: TEAM_ID, type: "http" });
		expect(other).toMatchObject({ totalChecks: 1, teamId: OTHER_TEAM_ID, type: "pagespeed" });
	});

	it("gives a daily row an uptime block only when its 15-minute rows have one", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck(at(1), { timings: { start: 1, phases: PHASES } });
		await seedCheck(at(5), {}, { monitorId: OTHER_MONITOR_ID, type: "docker" });
		await rollUp(repo);

		await repo.compactDay(DAY_START);

		const [mine] = await findRows(1440);
		const [other] = await findRows(1440, OTHER_MONITOR_ID);
		expect(mine?.uptime).toMatchObject({ dnsSum: 10 });
		expect(other?.uptime).toBeUndefined();
	});

	it("leaves the daily row as it is when run again", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck(at(1));
		await seedCheck(at(700));
		await rollUp(repo);

		await repo.compactDay(DAY_START);
		await repo.compactDay(DAY_START);

		const daily = await findRows(1440);
		expect(daily).toHaveLength(1);
		expect(daily[0]?.totalChecks).toBe(2);
	});

	it("writes the same daily row when the day is compacted again before its 15-minute rows are deleted", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck(at(1));
		await seedCheck(at(700));
		await rollUp(repo);
		const fineRows = await CheckRollupModel.collection.find({ bucketMinutes: 15 }).toArray();
		await repo.compactDay(DAY_START);
		await CheckRollupModel.collection.insertMany(fineRows);

		await repo.compactDay(DAY_START);

		const daily = await findRows(1440);
		expect(daily).toHaveLength(1);
		expect(daily[0]?.totalChecks).toBe(2);
		expect(await findRows(15)).toHaveLength(0);
	});

	it("does nothing for a day with no rows", async () => {
		const repo = new MongoCheckRollupsRepository();

		await repo.compactDay(DAY_START);

		expect(await CheckRollupModel.countDocuments()).toBe(0);
	});
});

describe("MongoCheckRollupsRepository compaction lookups", () => {
	it("returns null for both when there are no rows", async () => {
		const repo = new MongoCheckRollupsRepository();

		await expect(repo.findCompactedThrough()).resolves.toBeNull();
		await expect(repo.findOldestBucketStart()).resolves.toBeNull();
	});

	it("reports the day after the newest daily row as compacted through", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck(new Date(DAY_START.getTime() - DAY_MS + MINUTE_MS));
		await seedCheck(at(1));
		await seedCheck(new Date(NEXT_DAY_START.getTime() + MINUTE_MS));
		await rollUp(repo);

		await repo.compactDay(new Date(DAY_START.getTime() - DAY_MS));
		await repo.compactDay(DAY_START);

		const through = await repo.findCompactedThrough();
		expect(through?.toISOString()).toBe("2026-03-11T00:00:00.000Z");
	});

	it("finds the oldest 15-minute row, ignoring daily rows", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck(new Date(DAY_START.getTime() - DAY_MS + MINUTE_MS));
		await seedCheck(at(20));
		await rollUp(repo);
		await repo.compactDay(new Date(DAY_START.getTime() - DAY_MS));

		const oldest = await repo.findOldestBucketStart();

		expect(oldest?.toISOString()).toBe("2026-03-10T00:15:00.000Z");
	});
});
