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

const raidArray = (state: string, degradedDisks: number | null, syncAction: string | null) => ({
	device: "/dev/md0",
	level: "raid1",
	state,
	raid_disks: 2,
	degraded_disks: degradedDisks,
	sync_action: syncAction,
	sync_progress: null,
	members: [{ device: "/dev/sda1", state: "in_sync" }],
});

const reading = (
	cpuUsage: number | null,
	memoryUsage: number,
	temperature: (number | null)[] | null = [40, 50],
	counter = 0,
	raid = raidArray("clean", 0, "idle")
) => ({
	cpu: { physical_core: 4, logical_core: 8, frequency: 4800, current_frequency: 3000, temperature, usage_percent: cpuUsage },
	memory: { total_bytes: 1000, available_bytes: 600, used_bytes: 400, usage_percent: memoryUsage },
	disk: [
		{ device: "/dev/sda1", mountpoint: "/", usage_percent: memoryUsage, used_inodes: 10, read_bytes: counter, write_time: counter / 2 },
		{ device: "/dev/sdb1", mountpoint: "/data", usage_percent: 0.5, read_bytes: null, write_time: null },
	],
	net: [
		{ name: "eth0", bytes_sent: counter, packets_recv: counter / 10, err_in: counter / 100 },
		{ name: "lo", bytes_sent: 0, packets_recv: 0, err_in: 0 },
	],
	raid: [raid],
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
	await seedCheck(20 * DAY_MS, reading(0.2, 0.3, [40, 50], 1000));
	await seedCheck(20 * DAY_MS - MINUTE_MS, reading(0.4, 0.5, [60, 70, 80], 7000, raidArray("active", 1, "recover")));
	await seedCheck(10 * DAY_MS, { ...reading(0.9, 0.9), egressStatus: "degraded" });
	await seedCheck(3 * DAY_MS, reading(null, 0.4, null, 500000));
	await seedCheck(3 * DAY_MS - MINUTE_MS, { status: false, statusCode: 5000 });
	await seedCheck(3 * DAY_MS - 2 * MINUTE_MS, reading(0.5, 0.4, null, 1200, raidArray("clean", null, null)));
	await seedCheck(5 * HOUR_MS, reading(0.6, 0.2, [20, null], 3000));
	await seedCheck(5 * HOUR_MS - MINUTE_MS, reading(0.8, 0.6, [40, 50], 9000));
	await seedCheck(30 * MINUTE_MS, reading(0.1, 0.7, [40, 50], 10000));
	await seedCheck(29 * MINUTE_MS, reading(0.1, 0.7, [40, 50], 16000, raidArray("active", 1, "resync")));
	await seedCheck(20 * MINUTE_MS, { status: false, statusCode: 5000 });
	await seedCheck(MINUTE_MS, reading(0.3, 0.1, [40, 50], 20000));
	await seedCheck(3 * DAY_MS, reading(1, 1), OTHER_MONITOR_ID);
};

describe("MongoCheckRollupsRepository.findHardwareMetrics", () => {
	it.each(["day", "week", "month"] as const)("returns what the raw read returns for the %s range", async (dateRange) => {
		const { rollUpEverything, readRollups, readRaw } = setup();
		await seedHistory();
		await rollUpEverything();

		const [fromRollups, fromRaw] = await Promise.all([readRollups(dateRange), readRaw(dateRange)]);

		expect(fromRaw.buckets.length).toBeGreaterThan(1);
		expect(fromRaw.disks[0]?.buckets.some((bucket) => bucket.readBytesPerSecond !== null)).toBe(true);
		expect(fromRaw.interfaces[0]?.buckets.some((bucket) => bucket.bytesSentPerSecond !== null)).toBe(true);
		expect(fromRaw.raid[0]?.buckets.length).toBeGreaterThan(0);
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

	it("reads disks, interfaces and RAID from rollup rows, not from raw checks", async () => {
		const { rollUpEverything, readRollups } = setup();
		await seedCheck(3 * DAY_MS, reading(0.2, 0.3, [40, 50], 1000));
		await seedCheck(3 * DAY_MS - MINUTE_MS, reading(0.4, 0.5, [40, 50], 7000, raidArray("active", 1, "recover")));
		await rollUpEverything();
		await CheckModel.deleteMany({});

		const result = await readRollups("week");

		expect(result.disks.map((disk) => [disk.device, disk.latest])).toEqual([
			["/dev/sda1", null],
			["/dev/sdb1", null],
		]);
		expect(result.disks[0]?.buckets[0]).toMatchObject({
			usage: 0.4,
			readBytesPerSecond: expect.closeTo(100, 1),
			writeQueueDepth: expect.closeTo(0.05, 3),
		});
		expect(result.disks[1]?.buckets[0]).toMatchObject({ usage: 0.5, readBytesPerSecond: null });
		expect(result.interfaces.map((entry) => entry.name)).toEqual(["eth0", "lo"]);
		expect(result.interfaces[0]?.buckets[0]).toMatchObject({
			bytesSentPerSecond: expect.closeTo(100, 1),
			packetsRecvPerSecond: expect.closeTo(10, 1),
			errIn: 60,
		});
		expect(result.raid[0]?.buckets[0]).toMatchObject({ states: ["active", "clean"], syncActions: ["idle", "recover"], maxDegradedDisks: 1 });
	});

	it("counts a counter pair across the start of the raw tail once", async () => {
		const { rollUpEverything, readRollups, readRaw } = setup();
		const sinceRawTailStart = Date.now() - (Math.floor(Date.now() / BUCKET_MS) * BUCKET_MS - 2 * HOUR_MS);
		await seedCheck(sinceRawTailStart + 2 * MINUTE_MS, reading(0.2, 0.3, [40, 50], 0));
		await seedCheck(sinceRawTailStart + MINUTE_MS, reading(0.2, 0.3, [40, 50], 600));
		await seedCheck(sinceRawTailStart - MINUTE_MS + 1000, reading(0.2, 0.3, [40, 50], 1800));
		await seedCheck(sinceRawTailStart - 2 * MINUTE_MS + 1000, reading(0.2, 0.3, [40, 50], 2400));
		await rollUpEverything();

		const [fromRollups, fromRaw] = await Promise.all([readRollups("week"), readRaw("week")]);

		expect(rounded(fromRollups.interfaces)).toEqual(rounded(fromRaw.interfaces));
		expect(rounded(fromRollups.disks)).toEqual(rounded(fromRaw.disks));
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
