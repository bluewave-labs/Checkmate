import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { CheckModel } from "../../src/domain/checks/check.model.ts";
import { CheckRollupModel } from "../../src/domain/check-rollups/check-rollup.model.ts";
import MongoCheckRollupsRepository from "../../src/domain/check-rollups/check-rollup.repository.mongo.ts";
import { MonitorModel } from "../../src/domain/monitors/monitor.model.ts";
import { backfillHardwareRollups } from "../../src/db/migration/0014_backfillHardwareRollups.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";

const logger = createMockLogger();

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

afterEach(() => {
	jest.restoreAllMocks();
});

beforeEach(async () => {
	await CheckModel.deleteMany({});
	await CheckRollupModel.deleteMany({});
	await MonitorModel.collection.deleteMany({});
});

const TEAM_ID = new mongoose.Types.ObjectId();
const MONITOR_ID = new mongoose.Types.ObjectId();
const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const THREE_DAYS_AGO = Math.floor((Date.now() - 3 * DAY_MS) / (15 * MINUTE_MS)) * 15 * MINUTE_MS;
const at = (base: number, minutes: number) => new Date(base + minutes * MINUTE_MS);

const reading = (cpuUsage: number, readBytes: number) => ({
	cpu: { usage_percent: cpuUsage, current_frequency: 3000, temperature: [40] },
	memory: { used_bytes: 400, available_bytes: 600, usage_percent: 0.4 },
	disk: [{ device: "/dev/sda1", mountpoint: "/", usage_percent: 0.3, read_bytes: readBytes }],
	net: [{ name: "eth0", bytes_sent: readBytes }],
});

const seedCheck = (createdAt: Date, overrides: Record<string, unknown> = {}, metadata: Record<string, unknown> = {}) =>
	CheckModel.collection.insertOne({
		metadata: { monitorId: MONITOR_ID, teamId: TEAM_ID, type: "hardware", ...metadata },
		status: true,
		responseTime: 100,
		createdAt,
		...overrides,
	});

const seedMonitor = (type = "hardware") => MonitorModel.collection.insertOne({ _id: MONITOR_ID, type, interval: MINUTE_MS });

const rollUpCoreOnly = async () => {
	await new MongoCheckRollupsRepository().rollUp(new Date(THREE_DAYS_AGO), new Date());
	await CheckRollupModel.collection.updateMany({}, { $unset: { hardware: "" } });
};

const findRows = () => CheckRollupModel.find({ monitorId: MONITOR_ID }).sort({ bucketStart: 1 }).lean();

describe("0014_backfillHardwareRollups", () => {
	it("adds the hardware block to rows that lack it, across more than one day", async () => {
		await seedMonitor();
		await seedCheck(at(THREE_DAYS_AGO, 1), reading(0.2, 0));
		await seedCheck(at(THREE_DAYS_AGO, 2), reading(0.4, 600));
		await seedCheck(at(THREE_DAYS_AGO + 2 * DAY_MS, 1), reading(0.8, 1200));
		await rollUpCoreOnly();

		await backfillHardwareRollups(logger);

		const rows = await findRows();
		expect(rows).toHaveLength(2);
		expect(rows[0]?.hardware?.cpuUsage.count).toBe(2);
		expect(rows[0]?.hardware?.cpuUsage.sum).toBeCloseTo(0.6);
		expect(rows[0]?.hardware?.disks?.[0]?.readBytes).toEqual({ change: 600, seconds: 60 });
		expect(rows[0]?.hardware?.interfaces?.[0]?.bytesSent).toEqual({ change: 600, seconds: 60 });
		expect(rows[1]?.hardware?.cpuUsage).toEqual({ sum: 0.8, count: 1 });
	});

	it("leaves the core fields as they are when raw checks have since expired", async () => {
		await seedMonitor();
		await seedCheck(at(THREE_DAYS_AGO, 1), reading(0.2, 0));
		await seedCheck(at(THREE_DAYS_AGO, 2), reading(0.4, 600));
		await rollUpCoreOnly();
		await CheckModel.deleteMany({ createdAt: at(THREE_DAYS_AGO, 1) });

		await backfillHardwareRollups(logger);

		const [row] = await findRows();
		expect(row).toMatchObject({ totalChecks: 2, upChecks: 2, responseTimeSum: 200 });
		expect(row?.hardware?.cpuUsage).toEqual({ sum: 0.4, count: 1 });
	});

	it("reads no checks when there are no rollup rows, as on a first upgrade", async () => {
		await seedMonitor();
		await seedCheck(at(THREE_DAYS_AGO, 1), reading(0.2, 0));
		const aggregate = jest.spyOn(CheckModel, "aggregate");

		await backfillHardwareRollups(logger);

		expect(aggregate).not.toHaveBeenCalled();
		expect(await CheckRollupModel.countDocuments()).toBe(0);
	});

	it("reads no checks when every hardware row already has its block", async () => {
		await seedMonitor();
		await seedCheck(at(THREE_DAYS_AGO, 1), reading(0.2, 0));
		await new MongoCheckRollupsRepository().rollUp(new Date(THREE_DAYS_AGO), new Date(), [
			{ monitorId: MONITOR_ID.toString(), intervalMs: MINUTE_MS },
		]);
		const aggregate = jest.spyOn(CheckModel, "aggregate");

		await backfillHardwareRollups(logger);

		expect(aggregate).not.toHaveBeenCalled();
	});

	it("creates no rows where the rollup job has not written one", async () => {
		await seedMonitor();
		await seedCheck(at(THREE_DAYS_AGO, 1), reading(0.2, 0));

		await backfillHardwareRollups(logger);

		expect(await findRows()).toHaveLength(0);
	});

	it("does not roll up the bucket that is still open", async () => {
		await seedMonitor();
		await seedCheck(new Date(Date.now() + 5 * MINUTE_MS), reading(0.2, 0));
		await new MongoCheckRollupsRepository().rollUp(new Date(THREE_DAYS_AGO), new Date(Date.now() + 30 * MINUTE_MS));
		await CheckRollupModel.collection.updateMany({}, { $unset: { hardware: "" } });

		await backfillHardwareRollups(logger);

		const [row] = await findRows();
		expect(row?.hardware).toBeUndefined();
	});

	it("does nothing without hardware monitors", async () => {
		await seedMonitor("http");
		await seedCheck(at(THREE_DAYS_AGO, 1), reading(0.2, 0));
		await rollUpCoreOnly();

		await backfillHardwareRollups(logger);

		const [row] = await findRows();
		expect(row?.hardware).toBeUndefined();
	});

	it("does nothing without hardware checks, and can run twice", async () => {
		await seedMonitor();

		await backfillHardwareRollups(logger);
		await backfillHardwareRollups(logger);

		expect(await CheckRollupModel.countDocuments()).toBe(0);
	});
});
