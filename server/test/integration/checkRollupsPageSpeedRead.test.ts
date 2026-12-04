import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { CheckModel } from "../../src/domain/checks/check.model.ts";
import { CheckRollupModel } from "../../src/domain/check-rollups/check-rollup.model.ts";
import MongoCheckRollupsRepository from "../../src/domain/check-rollups/check-rollup.repository.mongo.ts";
import MongoChecksRepository from "../../src/domain/checks/check.repository.mongo.ts";
import type { PageSpeedChecksResult } from "../../src/domain/checks/check.type.ts";
import type { DateRange } from "../../src/types/query.ts";
import type { ILogger } from "../../src/utils/logger.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";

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

const MONITOR_ID = new mongoose.Types.ObjectId();
const OTHER_MONITOR_ID = new mongoose.Types.ObjectId();
const TEAM_ID = new mongoose.Types.ObjectId();
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const scores = (performance: number | null, accessibility = 90, bestPractices = 80, seo = 70) => ({
	performance,
	accessibility,
	bestPractices,
	seo,
});

const seedCheck = (ageMs: number, overrides: Record<string, unknown> = {}, monitorId = MONITOR_ID) =>
	CheckModel.collection.insertOne({
		metadata: { monitorId, teamId: TEAM_ID, type: "pagespeed" },
		status: true,
		responseTime: 9000,
		createdAt: new Date(Date.now() - ageMs),
		...overrides,
	});

const setup = () => {
	const rollups = new MongoCheckRollupsRepository();
	const checks = new MongoChecksRepository(createMockLogger() as unknown as ILogger);
	const rollUpEverything = () => rollups.rollUp(new Date(Date.now() - 400 * DAY_MS), new Date(Math.floor(Date.now() / DAY_MS) * DAY_MS));
	const rollUpIncludingToday = () => rollups.rollUp(new Date(Date.now() - 400 * DAY_MS), new Date(Date.now() + DAY_MS));
	const readRollups = (dateRange: DateRange) => rollups.findPageSpeedDateRange(MONITOR_ID.toString(), dateRange);
	const readRaw = async (dateRange: DateRange) =>
		(await checks.findByDateRangeAndMonitorId(MONITOR_ID.toString(), dateRange, { type: "pagespeed" })) as PageSpeedChecksResult;
	return { rollUpEverything, rollUpIncludingToday, readRollups, readRaw };
};

const rounded = (value: unknown): unknown => {
	if (typeof value === "number") return Math.round(value * 1e6) / 1e6;
	if (Array.isArray(value)) return value.map(rounded);
	if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, rounded(entry)]));
	return value;
};

const seedHistory = async () => {
	await seedCheck(20 * DAY_MS, scores(40, 80, 70, 60));
	await seedCheck(10 * DAY_MS, { ...scores(0, 0, 0, 0), egressStatus: "degraded" });
	await seedCheck(3 * DAY_MS, scores(55, 91, 77, 68));
	await seedCheck(3 * DAY_MS - HOUR_MS, scores(null, 93, 79, 70));
	await seedCheck(3 * DAY_MS - 2 * HOUR_MS, { status: false });
	await seedCheck(5 * HOUR_MS, scores(60));
	await seedCheck(30 * MINUTE_MS, scores(90, 100, 100, 100));
	await seedCheck(1000, scores(70));
	await seedCheck(3 * DAY_MS, scores(1, 1, 1, 1), OTHER_MONITOR_ID);
};

describe("MongoCheckRollupsRepository.findPageSpeedDateRange", () => {
	it.each(["week", "month", "year", "all"] as const)("returns the same result as the raw query for the %s range", async (dateRange) => {
		const { rollUpEverything, readRollups, readRaw } = setup();
		await seedHistory();
		await rollUpEverything();

		const fromRollups = await readRollups(dateRange);
		const fromRaw = await readRaw(dateRange);

		expect(fromRaw.groupedChecks.length).toBeGreaterThan(1);
		expect(rounded(fromRollups)).toEqual(rounded(fromRaw));
	});

	it("reads days that have ended from rollup rows, not from raw checks", async () => {
		const { rollUpEverything, readRollups, readRaw } = setup();
		await seedHistory();
		await rollUpEverything();
		const fromRaw = await readRaw("month");
		await CheckModel.deleteMany({ createdAt: { $lt: new Date(Date.now() - 2 * DAY_MS) } });

		const fromRollups = await readRollups("month");

		expect(fromRollups.groupedChecks.length).toBeGreaterThan(2);
		expect(rounded(fromRollups)).toEqual(rounded(fromRaw));
	});

	it("reads today from raw checks", async () => {
		const { readRollups } = setup();
		await seedCheck(30 * MINUTE_MS, scores(40));
		await seedCheck(1000, scores(60));

		const result = await readRollups("week");

		expect(result.groupedChecks.reduce((sum, bucket) => sum + bucket.performance, 0) / result.groupedChecks.length).toBeCloseTo(50, 0);
	});

	it("does not count today twice when it has a rollup row", async () => {
		const { rollUpIncludingToday, readRollups, readRaw } = setup();
		await seedCheck(30 * MINUTE_MS, scores(40));
		await rollUpIncludingToday();

		const [fromRollups, fromRaw] = await Promise.all([readRollups("week"), readRaw("week")]);

		expect(rounded(fromRollups)).toEqual(rounded(fromRaw));
	});

	it("leaves out a day that holds only degraded checks", async () => {
		const { rollUpEverything, readRollups } = setup();
		await seedCheck(3 * DAY_MS, { ...scores(50), egressStatus: "degraded" });
		await rollUpEverything();

		const result = await readRollups("week");

		expect(result).toEqual({ monitorType: "pagespeed", groupedChecks: [] });
	});

	it("gives null scores for a day whose row has no pagespeed block yet", async () => {
		const { rollUpEverything, readRollups } = setup();
		await seedCheck(3 * DAY_MS, scores(50));
		await rollUpEverything();
		await CheckRollupModel.collection.updateMany({}, { $unset: { pagespeed: "" } });
		await CheckModel.deleteMany({});

		const result = await readRollups("week");

		expect(result.groupedChecks).toHaveLength(1);
		expect(result.groupedChecks[0]).toMatchObject({ performance: null, accessibility: null, bestPractices: null, seo: null });
	});

	it("returns no buckets for a monitor with no checks", async () => {
		const { readRollups } = setup();

		await expect(readRollups("month")).resolves.toEqual({ monitorType: "pagespeed", groupedChecks: [] });
	});
});
