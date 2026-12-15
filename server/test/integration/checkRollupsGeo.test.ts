import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { CheckModel } from "../../src/domain/checks/check.model.ts";
import { CheckRollupModel } from "../../src/domain/check-rollups/check-rollup.model.ts";
import MongoCheckRollupsRepository from "../../src/domain/check-rollups/check-rollup.repository.mongo.ts";
import { GeoCheckModel } from "../../src/domain/geo-checks/geo-check.model.ts";

let mongod: MongoMemoryServer;

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
	await CheckModel.createCollection();
	await GeoCheckModel.createCollection();
	await CheckRollupModel.init();
}, 120_000);

afterAll(async () => {
	await mongoose.disconnect();
	await mongod.stop();
});

beforeEach(async () => {
	await CheckModel.deleteMany({});
	await GeoCheckModel.deleteMany({});
	await CheckRollupModel.deleteMany({});
});

const TEAM_ID = new mongoose.Types.ObjectId();
const MONITOR_ID = new mongoose.Types.ObjectId();
const OTHER_MONITOR_ID = new mongoose.Types.ObjectId();

const DAY_START = new Date("2026-03-10T00:00:00.000Z");
const at = (minutes: number) => new Date(DAY_START.getTime() + minutes * 60_000);
const day = (days: number, minutes = 0) => at(days * 24 * 60 + minutes);

const result = (continent: string, total: number | null, status = true) => ({
	location: { continent, region: "region", country: "CA", state: "ON", city: "Toronto", longitude: 1, latitude: 2 },
	status,
	statusCode: status ? 200 : 500,
	timings: { total, dns: 1, tcp: 2, tls: 3, firstByte: 4, download: 5 },
});

const seedCheck = (createdAt: Date, monitorId = MONITOR_ID, overrides: Record<string, unknown> = {}) =>
	CheckModel.collection.insertOne({
		metadata: { monitorId, teamId: TEAM_ID, type: "http" },
		status: true,
		responseTime: 100,
		createdAt,
		...overrides,
	});

const seedGeoCheck = (createdAt: Date, results: unknown[], monitorId = MONITOR_ID) =>
	GeoCheckModel.collection.insertOne({
		metadata: { monitorId, teamId: TEAM_ID, type: "http" },
		results,
		createdAt,
	});

const findRows = (monitorId = MONITOR_ID) => CheckRollupModel.find({ monitorId }).sort({ bucketStart: 1 }).lean();

describe("MongoCheckRollupsRepository.rollUp geo block", () => {
	it("writes one item per continent with the counts and the response-time sum for the day", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck(at(1));
		await seedGeoCheck(at(1), [result("NA", 100), result("EU", 200)]);
		await seedGeoCheck(at(600), [result("NA", 300, false), result("EU", 400)]);

		await repo.rollUp(day(0), day(1));

		const [row] = await findRows();
		expect(row).toMatchObject({ type: "http", totalChecks: 1, upChecks: 1 });
		expect(row?.geo?.continents).toEqual([
			{ continent: "EU", totalChecks: 2, upChecks: 2, responseTimeSum: 600, responseTimeCount: 2 },
			{ continent: "NA", totalChecks: 2, upChecks: 1, responseTimeSum: 400, responseTimeCount: 2 },
		]);
	});

	it("adds up several locations of the same continent", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck(at(1));
		await seedGeoCheck(at(1), [result("EU", 100), result("EU", 300), result("AS", 50)]);

		await repo.rollUp(day(0), day(1));

		const [row] = await findRows();
		expect(row?.geo?.continents).toEqual([
			{ continent: "AS", totalChecks: 1, upChecks: 1, responseTimeSum: 50, responseTimeCount: 1 },
			{ continent: "EU", totalChecks: 2, upChecks: 2, responseTimeSum: 400, responseTimeCount: 2 },
		]);
	});

	it("writes one block per monitor per day", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck(day(0, 1));
		await seedCheck(day(1, 1));
		await seedCheck(day(0, 1), OTHER_MONITOR_ID);
		await seedGeoCheck(day(0, 1), [result("EU", 100)]);
		await seedGeoCheck(day(1, 1), [result("EU", 300)]);
		await seedGeoCheck(day(0, 5), [result("OC", 900)], OTHER_MONITOR_ID);

		await repo.rollUp(day(0), day(2));

		const rows = await findRows();
		expect(rows.map((row) => [row.bucketStart.toISOString(), row.geo?.continents[0]?.responseTimeSum])).toEqual([
			["2026-03-10T00:00:00.000Z", 100],
			["2026-03-11T00:00:00.000Z", 300],
		]);
		expect((await findRows(OTHER_MONITOR_ID))[0]?.geo?.continents).toEqual([
			{ continent: "OC", totalChecks: 1, upChecks: 1, responseTimeSum: 900, responseTimeCount: 1 },
		]);
	});

	it("counts a result without a response time and leaves it out of the response-time count", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck(at(1));
		await seedGeoCheck(at(1), [result("EU", 100)]);
		await seedGeoCheck(at(2), [result("EU", null, false)]);

		await repo.rollUp(day(0), day(1));

		const [row] = await findRows();
		expect(row?.geo?.continents).toEqual([{ continent: "EU", totalChecks: 2, upChecks: 1, responseTimeSum: 100, responseTimeCount: 1 }]);
	});

	it("writes no geo block for a monitor without geo checks", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck(at(1));

		await repo.rollUp(day(0), day(1));

		const [row] = await findRows();
		expect(row?.totalChecks).toBe(1);
		expect(row).not.toHaveProperty("geo");
	});

	it("leaves the core fields alone when it attaches the block", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck(at(1), MONITOR_ID, { responseTime: 250 });
		await seedCheck(at(2), MONITOR_ID, { status: false, responseTime: 5000 });
		await seedGeoCheck(at(1), [result("EU", 100)]);

		await repo.rollUp(day(0), day(1));

		const [row] = await findRows();
		expect(row).toMatchObject({ totalChecks: 2, upChecks: 1, downChecks: 1, responseTimeSum: 5250, responseTimeCount: 2 });
		expect(row?.geo?.continents).toHaveLength(1);
	});

	it("writes a row with zero check counts for a day that has geo checks and no checks", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedGeoCheck(at(1), [result("EU", 100)]);

		await repo.rollUp(day(0), day(1));

		const [row] = await findRows();
		expect(row).toMatchObject({
			monitorId: MONITOR_ID,
			teamId: TEAM_ID,
			type: "http",
			totalChecks: 0,
			upChecks: 0,
			downChecks: 0,
			degradedChecks: 0,
			responseTimeSum: 0,
			responseTimeCount: 0,
		});
		expect(row?.bucketStart.toISOString()).toBe("2026-03-10T00:00:00.000Z");
		expect(row?.updatedAt).toBeInstanceOf(Date);
		expect(row?.geo?.continents).toEqual([{ continent: "EU", totalChecks: 1, upChecks: 1, responseTimeSum: 100, responseTimeCount: 1 }]);
	});

	it("treats the window as half-open", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck(day(0, 1));
		await seedGeoCheck(day(0, 1439), [result("EU", 100)]);
		await seedGeoCheck(day(1, 0), [result("EU", 900)]);

		await repo.rollUp(day(0), day(1));

		const rows = await findRows();
		expect(rows).toHaveLength(1);
		expect(rows[0]?.geo?.continents[0]).toMatchObject({ totalChecks: 1, responseTimeSum: 100 });
	});

	it("is idempotent and replaces the block when the day is rolled up again", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck(at(1));
		await seedGeoCheck(at(1), [result("EU", 100)]);
		await repo.rollUp(day(0), day(1));
		await repo.rollUp(day(0), day(1));

		await seedGeoCheck(at(5), [result("EU", 300), result("NA", 50)]);
		await repo.rollUp(day(0), day(1));

		const rows = await findRows();
		expect(rows).toHaveLength(1);
		expect(rows[0]?.totalChecks).toBe(1);
		expect(rows[0]?.geo?.continents).toEqual([
			{ continent: "EU", totalChecks: 2, upChecks: 2, responseTimeSum: 400, responseTimeCount: 2 },
			{ continent: "NA", totalChecks: 1, upChecks: 1, responseTimeSum: 50, responseTimeCount: 1 },
		]);
	});
});
