import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { CheckModel } from "../../src/domain/checks/check.model.ts";
import { CheckRollupModel } from "../../src/domain/check-rollups/check-rollup.model.ts";
import MongoCheckRollupsRepository from "../../src/domain/check-rollups/check-rollup.repository.mongo.ts";
import MongoChecksRepository from "../../src/domain/checks/check.repository.mongo.ts";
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
const BUCKET_MS = 15 * MINUTE_MS;
const INTERVAL_MS = MINUTE_MS;
const INTERVALS = [{ monitorId: MONITOR_ID.toString(), intervalMs: INTERVAL_MS }];

const reading = (cpuUsage: number | null, memoryUsage: number, temperature: (number | null)[] | null = [40, 50]) => ({
	cpu: { physical_core: 4, logical_core: 8, frequency: 4800, current_frequency: 3000, temperature, usage_percent: cpuUsage },
	memory: { total_bytes: 1000, available_bytes: 600, used_bytes: 400, usage_percent: memoryUsage },
	disk: [{ device: "/dev/sda1", mountpoint: "/", usage_percent: 0.3, read_bytes: 0 }],
	net: [{ name: "eth0", bytes_sent: 0 }],
});

const seedCheck = (ageMs: number, overrides: Record<string, unknown> = {}, monitorId = MONITOR_ID) =>
	CheckModel.collection.insertOne({
		metadata: { monitorId, teamId: TEAM_ID, type: "hardware" },
		status: true,
		responseTime: 100,
		createdAt: new Date(Date.now() - ageMs),
		...overrides,
	});

const setup = () => {
	const rollups = new MongoCheckRollupsRepository();
	const checks = new MongoChecksRepository(createMockLogger() as unknown as ILogger);
	const rollUpEverything = () =>
		rollups.rollUp(new Date(Date.now() - 400 * DAY_MS), new Date(Math.floor(Date.now() / BUCKET_MS) * BUCKET_MS), INTERVALS);
	const readRollups = (dateRange: DateRange) => rollups.findHardwareMetrics(MONITOR_ID.toString(), dateRange, INTERVAL_MS);
	const readRaw = (dateRange: DateRange) => checks.findHardwareMetrics(MONITOR_ID.toString(), dateRange, INTERVAL_MS);
	return { rollUpEverything, readRollups, readRaw };
};

const rounded = (value: unknown): unknown => {
	if (typeof value === "number") return Math.round(value * 1e6) / 1e6;
	if (Array.isArray(value)) return value.map(rounded);
	if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, rounded(entry)]));
	return value;
};

const seedHistory = async () => {
	await seedCheck(20 * DAY_MS, reading(0.2, 0.3));
	await seedCheck(20 * DAY_MS - MINUTE_MS, reading(0.4, 0.5, [60, 70, 80]));
	await seedCheck(10 * DAY_MS, { ...reading(0.9, 0.9), egressStatus: "degraded" });
	await seedCheck(3 * DAY_MS, reading(null, 0.4, null));
	await seedCheck(3 * DAY_MS - MINUTE_MS, { status: false, statusCode: 5000 });
	await seedCheck(5 * HOUR_MS, reading(0.6, 0.2, [20, null]));
	await seedCheck(5 * HOUR_MS - MINUTE_MS, reading(0.8, 0.6));
	await seedCheck(30 * MINUTE_MS, reading(0.1, 0.7));
	await seedCheck(20 * MINUTE_MS, { status: false, statusCode: 5000 });
	await seedCheck(MINUTE_MS, reading(0.3, 0.1));
	await seedCheck(3 * DAY_MS, reading(1, 1), OTHER_MONITOR_ID);
};

describe("MongoCheckRollupsRepository.findHardwareMetrics", () => {
	it.each(["day", "week", "month"] as const)("returns what the raw read returns for the %s range", async (dateRange) => {
		const { rollUpEverything, readRollups, readRaw } = setup();
		await seedHistory();
		await rollUpEverything();

		const [fromRollups, fromRaw] = await Promise.all([readRollups(dateRange), readRaw(dateRange)]);

		expect(fromRaw.buckets.length).toBeGreaterThan(1);
		expect(rounded(fromRollups)).toEqual(rounded(fromRaw));
	});

	it("reads the levels and the check counts from rollup rows, not from raw checks", async () => {
		const { rollUpEverything, readRollups } = setup();
		await seedCheck(3 * DAY_MS, reading(0.2, 0.3));
		await seedCheck(3 * DAY_MS - MINUTE_MS, reading(0.4, 0.5));
		await rollUpEverything();
		await CheckModel.deleteMany({});

		const result = await readRollups("week");

		expect(result.checks).toEqual({ total: 2, up: 2 });
		expect(result.buckets).toHaveLength(1);
		expect(result.buckets[0]?.cpu.usage).toBeCloseTo(0.3);
		expect(result.buckets[0]?.cpu.temperature).toEqual([40, 50]);
		expect(result.buckets[0]?.memory.usage).toBeCloseTo(0.4);
	});

	it("reads the last two hours from raw checks, including checks that are not rolled up yet", async () => {
		const { readRollups } = setup();
		await seedCheck(30 * MINUTE_MS, reading(0.2, 0.3));
		await seedCheck(MINUTE_MS, reading(0.6, 0.5));

		const result = await readRollups("day");

		expect(result.checks).toEqual({ total: 2, up: 2 });
		expect(result.buckets.reduce((sum, bucket) => sum + (bucket.cpu.usage ?? 0), 0)).toBeGreaterThan(0);
	});

	it("gives null levels for a bucket whose rows have no hardware block yet", async () => {
		const { rollUpEverything, readRollups } = setup();
		await seedCheck(3 * DAY_MS, reading(0.2, 0.3));
		await rollUpEverything();
		await CheckRollupModel.collection.updateMany({}, { $unset: { hardware: "" } });
		await CheckModel.deleteMany({});

		const result = await readRollups("week");

		expect(result.checks).toEqual({ total: 1, up: 1 });
		expect(result.buckets).toHaveLength(1);
		expect(result.buckets[0]).toMatchObject({ cpu: { usage: null, currentFrequency: null, temperature: [] }, memory: { usage: null } });
	});

	it("returns no buckets and zero counts for a monitor with no data", async () => {
		const { readRollups } = setup();

		await expect(readRollups("month")).resolves.toEqual({
			checks: { total: 0, up: 0 },
			latest: null,
			buckets: [],
			disks: [],
			interfaces: [],
			raid: [],
		});
	});
});
