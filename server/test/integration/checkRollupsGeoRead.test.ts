import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { CheckModel } from "../../src/domain/checks/check.model.ts";
import { CheckRollupModel } from "../../src/domain/check-rollups/check-rollup.model.ts";
import MongoCheckRollupsRepository from "../../src/domain/check-rollups/check-rollup.repository.mongo.ts";
import { GeoCheckModel } from "../../src/domain/geo-checks/geo-check.model.ts";
import MongoGeoChecksRepository from "../../src/domain/geo-checks/geo-check.repository.mongo.ts";
import type { GeoContinent } from "../../src/domain/geo-checks/geo-check.type.ts";
import type { DateRange } from "../../src/types/query.ts";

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

const MONITOR_ID = new mongoose.Types.ObjectId();
const OTHER_MONITOR_ID = new mongoose.Types.ObjectId();
const TEAM_ID = new mongoose.Types.ObjectId();
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const result = (continent: string, total: number | null, status = true) => ({
	location: { continent, region: "region", country: "CA", state: "ON", city: "Toronto", longitude: 1, latitude: 2 },
	status,
	statusCode: status ? 200 : 500,
	timings: { total, dns: 1, tcp: 2, tls: 3, firstByte: 4, download: 5 },
});

const seedGeoCheck = (ageMs: number, results: unknown[], monitorId = MONITOR_ID) =>
	GeoCheckModel.collection.insertOne({
		metadata: { monitorId, teamId: TEAM_ID, type: "http" },
		results,
		createdAt: new Date(Date.now() - ageMs),
	});

const setup = () => {
	const rollups = new MongoCheckRollupsRepository();
	const geoChecks = new MongoGeoChecksRepository();
	const rollUpEverything = () => rollups.rollUp(new Date(Date.now() - 400 * DAY_MS), new Date(Math.floor(Date.now() / DAY_MS) * DAY_MS));
	const rollUpIncludingToday = () => rollups.rollUp(new Date(Date.now() - 400 * DAY_MS), new Date(Date.now() + DAY_MS));
	const readRollups = (dateRange: DateRange, continents?: GeoContinent[]) => rollups.findGeoDateRange(MONITOR_ID.toString(), dateRange, continents);
	const readRaw = (dateRange: DateRange, continents?: GeoContinent[]) =>
		geoChecks.findGroupedByMonitorIdAndDateRange(MONITOR_ID.toString(), dateRange, continents);
	return { rollUpEverything, rollUpIncludingToday, readRollups, readRaw };
};

const seedHistory = async () => {
	await seedGeoCheck(20 * DAY_MS, [result("NA", 100), result("EU", 200)]);
	await seedGeoCheck(3 * DAY_MS, [result("NA", 120), result("EU", 220, false), result("EU", 260)]);
	await seedGeoCheck(3 * DAY_MS - HOUR_MS, [result("NA", 33.333), result("AS", 400)]);
	await seedGeoCheck(5 * HOUR_MS, [result("NA", 150), result("EU", 250)]);
	await seedGeoCheck(30 * MINUTE_MS, [result("NA", 90, false), result("EU", 310)]);
	await seedGeoCheck(1000, [result("NA", 70), result("OC", 800)]);
	await seedGeoCheck(3 * DAY_MS, [result("NA", 9999)], OTHER_MONITOR_ID);
};

describe("MongoCheckRollupsRepository.findGeoDateRange", () => {
	it.each(["week", "month", "year", "all"] as const)("returns the same result as the raw query for the %s range", async (dateRange) => {
		const { rollUpEverything, readRollups, readRaw } = setup();
		await seedHistory();
		await rollUpEverything();

		const [fromRollups, fromRaw] = await Promise.all([readRollups(dateRange), readRaw(dateRange)]);

		expect(fromRaw.length).toBeGreaterThan(3);
		expect(fromRollups).toEqual(fromRaw);
	});

	it("reads days that have ended from rollup rows, not from raw geo checks", async () => {
		const { rollUpEverything, readRollups, readRaw } = setup();
		await seedHistory();
		await rollUpEverything();
		const fromRaw = await readRaw("month");
		await GeoCheckModel.deleteMany({ createdAt: { $lt: new Date(Date.now() - 2 * DAY_MS) } });

		const fromRollups = await readRollups("month");

		expect(fromRollups.length).toBeGreaterThan(4);
		expect(fromRollups).toEqual(fromRaw);
	});

	it("reads today from raw geo checks", async () => {
		const { readRollups } = setup();
		await seedGeoCheck(1000, [result("NA", 70), result("NA", 130, false)]);

		const buckets = await readRollups("week");

		expect(buckets).toEqual([expect.objectContaining({ continent: "NA", totalChecks: 2, avgResponseTime: 100, uptimePercentage: 50 })]);
	});

	it("does not count today twice when it has a rollup row", async () => {
		const { rollUpIncludingToday, readRollups, readRaw } = setup();
		await seedGeoCheck(30 * MINUTE_MS, [result("NA", 70), result("EU", 90)]);
		await rollUpIncludingToday();

		const [fromRollups, fromRaw] = await Promise.all([readRollups("week"), readRaw("week")]);

		expect(fromRollups.reduce((sum, bucket) => sum + bucket.totalChecks, 0)).toBe(2);
		expect(fromRollups).toEqual(fromRaw);
	});

	it("keeps only the continents asked for", async () => {
		const { rollUpEverything, readRollups, readRaw } = setup();
		await seedHistory();
		await rollUpEverything();

		const [fromRollups, fromRaw] = await Promise.all([readRollups("month", ["EU", "OC"]), readRaw("month", ["EU", "OC"])]);

		expect([...new Set(fromRollups.map((bucket) => bucket.continent))].sort()).toEqual(["EU", "OC"]);
		expect(fromRollups).toEqual(fromRaw);
	});

	it("leaves out days whose row has no geo block", async () => {
		const { rollUpEverything, readRollups } = setup();
		await CheckModel.collection.insertOne({
			metadata: { monitorId: MONITOR_ID, teamId: TEAM_ID, type: "http" },
			status: true,
			responseTime: 100,
			createdAt: new Date(Date.now() - 3 * DAY_MS),
		});
		await rollUpEverything();

		await expect(readRollups("week")).resolves.toEqual([]);
	});

	it("returns no buckets for a monitor with no geo checks", async () => {
		const { readRollups } = setup();

		await expect(readRollups("month")).resolves.toEqual([]);
	});
});
