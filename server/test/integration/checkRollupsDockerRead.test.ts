import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { CheckModel } from "../../src/domain/checks/check.model.ts";
import { CheckRollupModel } from "../../src/domain/check-rollups/check-rollup.model.ts";
import MongoCheckRollupsRepository from "../../src/domain/check-rollups/check-rollup.repository.mongo.ts";
import MongoChecksRepository from "../../src/domain/checks/check.repository.mongo.ts";
import type { DockerChecksResult } from "../../src/domain/checks/check.type.ts";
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

const container = (name: string, cpuPct: number | null, memoryPct = 50, restartCount: number | null = 0) => ({
	id: `id-${name}`,
	name,
	state: "running",
	cpuPct,
	memoryUsedBytes: memoryPct * 1000,
	memoryPct,
	restartCount,
});

const seedCheck = (ageMs: number, containers: unknown[] | null, overrides: Record<string, unknown> = {}, monitorId = MONITOR_ID) =>
	CheckModel.collection.insertOne({
		metadata: { monitorId, teamId: TEAM_ID, type: "docker" },
		status: true,
		responseTime: 100,
		createdAt: new Date(Date.now() - ageMs),
		...(containers && {
			containers,
			containerSummary: { running: containers.length, total: containers.length + 1, stopped: 1, unhealthy: containers.length > 1 ? 1 : 0 },
		}),
		...overrides,
	});

const setup = () => {
	const rollups = new MongoCheckRollupsRepository();
	const checks = new MongoChecksRepository(createMockLogger() as unknown as ILogger);
	const rollUpEverything = () => rollups.rollUp(new Date(Date.now() - 400 * DAY_MS), new Date(Math.floor(Date.now() / DAY_MS) * DAY_MS));
	const rollUpIncludingToday = () => rollups.rollUp(new Date(Date.now() - 400 * DAY_MS), new Date(Date.now() + DAY_MS));
	const readHost = (dateRange: DateRange) => rollups.findDockerDateRange(MONITOR_ID.toString(), dateRange);
	const readHostRaw = async (dateRange: DateRange) =>
		(await checks.findByDateRangeAndMonitorId(MONITOR_ID.toString(), dateRange, { type: "docker" })) as DockerChecksResult;
	const readContainer = (name: string, dateRange: DateRange) => rollups.findDockerContainerChecks(MONITOR_ID.toString(), name, dateRange);
	const readContainerRaw = (name: string, dateRange: DateRange) => checks.findDockerContainerChecks(MONITOR_ID.toString(), name, dateRange);
	return { rollUpEverything, rollUpIncludingToday, readHost, readHostRaw, readContainer, readContainerRaw };
};

const rounded = (value: unknown): unknown => {
	if (typeof value === "number") return Math.round(value * 1e6) / 1e6;
	if (Array.isArray(value)) return value.map(rounded);
	if (value instanceof Date) return value.toISOString();
	if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, rounded(entry)]));
	return value;
};

const seedHistory = async () => {
	await seedCheck(20 * DAY_MS, [container("web", 10, 40, 1), container("db", 30, 60, 0)], { responseTime: 80 });
	await seedCheck(10 * DAY_MS, [container("web", 99, 99, 9)], { egressStatus: "degraded" });
	await seedCheck(3 * DAY_MS, [container("web", 20, 50, 2), container("db", 40, 70, 0)], { responseTime: 120 });
	await seedCheck(3 * DAY_MS - HOUR_MS, [container("web", null, 55, 4)]);
	await seedCheck(3 * DAY_MS - 2 * HOUR_MS, null, { status: false, responseTime: 5000 });
	await seedCheck(5 * HOUR_MS, [container("web", 60, 30, 0), container("job", 90, 10, 0)]);
	await seedCheck(30 * MINUTE_MS, [container("web", 70, 35, 1)]);
	await seedCheck(1000, [container("web", 80, 45, 1), container("db", 50, 75, 0)], { responseTime: 300 });
	await seedCheck(3 * DAY_MS, [container("web", 1, 1, 0)], {}, OTHER_MONITOR_ID);
};

describe("MongoCheckRollupsRepository.findDockerDateRange", () => {
	it.each(["week", "month", "year", "all"] as const)("returns the same result as the raw query for the %s range", async (dateRange) => {
		const { rollUpEverything, readHost, readHostRaw } = setup();
		await seedHistory();
		await rollUpEverything();

		const [fromRollups, fromRaw] = await Promise.all([readHost(dateRange), readHostRaw(dateRange)]);

		expect(fromRaw.aggregate.length).toBeGreaterThan(1);
		expect(fromRaw.latest?.containers).toHaveLength(2);
		expect(rounded(fromRollups)).toEqual(rounded(fromRaw));
	});

	it("reads days that have ended from rollup rows, not from raw checks", async () => {
		const { rollUpEverything, readHost, readHostRaw } = setup();
		await seedHistory();
		await rollUpEverything();
		const fromRaw = await readHostRaw("month");
		await CheckModel.deleteMany({ createdAt: { $lt: new Date(Date.now() - 2 * DAY_MS) } });

		const fromRollups = await readHost("month");

		expect(fromRollups.aggregate.length).toBeGreaterThan(2);
		expect(rounded(fromRollups)).toEqual(rounded(fromRaw));
	});

	it("does not count today twice when it has a rollup row", async () => {
		const { rollUpIncludingToday, readHost, readHostRaw } = setup();
		await seedCheck(30 * MINUTE_MS, [container("web", 10)]);
		await rollUpIncludingToday();

		const [fromRollups, fromRaw] = await Promise.all([readHost("week"), readHostRaw("week")]);

		expect(fromRollups.aggregateData.totalChecks).toBe(1);
		expect(rounded(fromRollups)).toEqual(rounded(fromRaw));
	});

	it("returns a day whose only check failed, with its counts and no container averages", async () => {
		const { rollUpEverything, readHost, readHostRaw } = setup();
		await seedCheck(5 * DAY_MS, null, { status: false, responseTime: 5000 });
		await seedCheck(3 * DAY_MS, [container("web", 10)]);
		await rollUpEverything();

		const [fromRollups, fromRaw] = await Promise.all([readHost("week"), readHostRaw("week")]);

		expect(fromRollups.aggregate[0]).toMatchObject({ totalCount: 1, upCount: 0, avgResponseTime: 5000, avgRunning: null, avgTotal: null });
		expect(fromRollups.aggregateData.totalChecks).toBe(2);
		expect(rounded(fromRollups)).toEqual(rounded(fromRaw));
	});

	it("gives null container averages for a day whose row has no docker block yet", async () => {
		const { rollUpEverything, readHost } = setup();
		await seedCheck(3 * DAY_MS, [container("web", 10)]);
		await rollUpEverything();
		await CheckRollupModel.collection.updateMany({}, { $unset: { docker: "" } });
		await CheckModel.deleteMany({});

		const result = await readHost("week");

		expect(result.aggregate).toHaveLength(1);
		expect(result.aggregate[0]).toMatchObject({
			totalCount: 1,
			upCount: 1,
			avgResponseTime: 100,
			avgRunning: null,
			avgTotal: null,
			avgUnhealthy: null,
		});
		expect(result.latest).toBeNull();
	});

	it("returns no buckets and zero counts for a monitor with no checks", async () => {
		const { readHost } = setup();

		await expect(readHost("month")).resolves.toEqual({
			monitorType: "docker",
			aggregateData: { totalChecks: 0 },
			upChecks: { totalChecks: 0 },
			aggregate: [],
			latest: null,
		});
	});
});

describe("MongoCheckRollupsRepository.findDockerContainerChecks", () => {
	it.each(["week", "month", "year", "all"] as const)("returns the same result as the raw query for the %s range", async (dateRange) => {
		const { rollUpEverything, readContainer, readContainerRaw } = setup();
		await seedHistory();
		await rollUpEverything();

		const [fromRollups, fromRaw] = await Promise.all([readContainer("web", dateRange), readContainerRaw("web", dateRange)]);

		expect(fromRaw.aggregate.length).toBeGreaterThan(1);
		expect(fromRaw.latest?.container.name).toBe("web");
		expect(rounded(fromRollups)).toEqual(rounded(fromRaw));
	});

	it("returns only the days on which the container appears", async () => {
		const { rollUpEverything, readContainer, readContainerRaw } = setup();
		await seedHistory();
		await rollUpEverything();

		const [fromRollups, fromRaw] = await Promise.all([readContainer("db", "month"), readContainerRaw("db", "month")]);

		expect(fromRollups.aggregate.length).toBeGreaterThan(1);
		expect(fromRollups.aggregate.length).toBeLessThan((await readContainer("web", "month")).aggregate.length + 1);
		expect(rounded(fromRollups)).toEqual(rounded(fromRaw));
	});

	it("reads days that have ended from rollup rows, not from raw checks", async () => {
		const { rollUpEverything, readContainer, readContainerRaw } = setup();
		await seedHistory();
		await rollUpEverything();
		const fromRaw = await readContainerRaw("web", "month");
		await CheckModel.deleteMany({ createdAt: { $lt: new Date(Date.now() - 2 * DAY_MS) } });

		const fromRollups = await readContainer("web", "month");

		expect(fromRollups.aggregate.length).toBeGreaterThan(2);
		expect(rounded(fromRollups)).toEqual(rounded(fromRaw));
	});

	it("does not count today twice when it has a rollup row", async () => {
		const { rollUpIncludingToday, readContainer, readContainerRaw } = setup();
		await seedCheck(30 * MINUTE_MS, [container("web", 10, 50, 3)]);
		await seedCheck(20 * MINUTE_MS, [container("web", 30, 50, 5)]);
		await rollUpIncludingToday();

		const [fromRollups, fromRaw] = await Promise.all([readContainer("web", "week"), readContainerRaw("web", "week")]);

		expect(rounded(fromRollups)).toEqual(rounded(fromRaw));
	});

	it("returns no buckets for a container that never appears", async () => {
		const { rollUpEverything, readContainer } = setup();
		await seedHistory();
		await rollUpEverything();

		await expect(readContainer("missing", "month")).resolves.toEqual({ aggregate: [], latest: null });
	});
});
