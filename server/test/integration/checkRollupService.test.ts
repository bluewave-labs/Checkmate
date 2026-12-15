import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { CheckModel } from "../../src/domain/checks/check.model.ts";
import { CheckRollupModel } from "../../src/domain/check-rollups/check-rollup.model.ts";
import MongoCheckRollupsRepository from "../../src/domain/check-rollups/check-rollup.repository.mongo.ts";
import MongoChecksRepository from "../../src/domain/checks/check.repository.mongo.ts";
import { CheckRollupService } from "../../src/domain/check-rollups/check-rollup.service.ts";
import type { IMonitorsRepository } from "../../src/domain/monitors/monitor.repository.interface.ts";
import type { ISettingsService } from "../../src/domain/app-settings/app-settings.service.ts";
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
const TEAM_ID = new mongoose.Types.ObjectId();

const seedCheckAt = (createdAt: Date) =>
	CheckModel.create({ metadata: { monitorId: MONITOR_ID, teamId: TEAM_ID, type: "http" }, status: true, responseTime: 100, createdAt });

const setup = () => {
	const settingsService = { getDBSettings: async () => ({ checkTTL: 366 }) } as unknown as ISettingsService;
	const checksRepository = new MongoChecksRepository(createMockLogger() as unknown as ILogger);
	const monitorsRepository = { findAllForScheduling: async () => [] } as unknown as IMonitorsRepository;
	return new CheckRollupService(new MongoCheckRollupsRepository(), checksRepository, settingsService, monitorsRepository);
};

const totalRolledChecks = async () => {
	const rows = await CheckRollupModel.find({ monitorId: MONITOR_ID }).lean();
	return rows.reduce((sum, row) => sum + row.totalChecks, 0);
};

const at = (iso: string) => new Date(iso);

afterEach(() => {
	jest.restoreAllMocks();
});

describe("CheckRollupService against MongoDB", () => {
	it("backfills every day that has ended from the oldest check and leaves today out", async () => {
		const service = setup();
		jest.spyOn(Date, "now").mockReturnValue(at("2026-03-10T10:00:00.000Z").getTime());
		await seedCheckAt(at("2026-03-07T10:00:00.000Z"));
		await seedCheckAt(at("2026-03-09T23:59:59.000Z"));
		await seedCheckAt(at("2026-03-10T00:00:00.000Z"));

		await service.rollUpClosedBuckets();

		const rows = await CheckRollupModel.find({ monitorId: MONITOR_ID }).sort({ bucketStart: 1 }).lean();
		expect(rows.map((row) => row.bucketStart.toISOString())).toEqual(["2026-03-07T00:00:00.000Z", "2026-03-09T00:00:00.000Z"]);
		expect(await totalRolledChecks()).toBe(2);
	});

	it("picks up a check that lands in yesterday while today is less than two hours old", async () => {
		const service = setup();
		jest.spyOn(Date, "now").mockReturnValue(at("2026-03-10T00:30:00.000Z").getTime());
		await seedCheckAt(at("2026-03-09T12:00:00.000Z"));
		await service.rollUpClosedBuckets();

		await seedCheckAt(at("2026-03-09T23:59:00.000Z"));
		await service.rollUpClosedBuckets();

		expect(await CheckRollupModel.countDocuments({ monitorId: MONITOR_ID })).toBe(1);
		expect(await totalRolledChecks()).toBe(2);
	});

	it("leaves yesterday's row alone once today is two hours old", async () => {
		const service = setup();
		const now = jest.spyOn(Date, "now").mockReturnValue(at("2026-03-10T00:30:00.000Z").getTime());
		await seedCheckAt(at("2026-03-09T12:00:00.000Z"));
		await service.rollUpClosedBuckets();

		now.mockReturnValue(at("2026-03-10T02:30:00.000Z").getTime());
		await seedCheckAt(at("2026-03-09T23:59:00.000Z"));
		await service.rollUpClosedBuckets();

		expect(await totalRolledChecks()).toBe(1);
	});
});
