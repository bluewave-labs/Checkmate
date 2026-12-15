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

const container = (name: string, cpuPct: number | null, memoryPct = 50, restartCount: number | null = 0) => ({
	id: `id-${name}`,
	name,
	state: "running",
	cpuPct,
	memoryUsedBytes: memoryPct * 1000,
	memoryPct,
	restartCount,
});

const seedCheck = (containers: unknown[], overrides: Record<string, unknown> = {}, metadata: Record<string, unknown> = {}) =>
	CheckModel.collection.insertOne({
		metadata: { monitorId: MONITOR_ID, teamId: TEAM_ID, type: "docker", ...metadata },
		status: true,
		responseTime: 100,
		createdAt: at(1),
		containerSummary: { running: containers.length, total: containers.length, stopped: 0, unhealthy: 0 },
		containers,
		...overrides,
	});

const findRows = (monitorId = MONITOR_ID) => CheckRollupModel.find({ monitorId }).sort({ bucketStart: 1 }).lean();

describe("MongoCheckRollupsRepository.rollUp docker containers", () => {
	it("writes one item per container with the sum and the count of each metric for the day", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck([container("web", 10, 40), container("db", 30, 60)], { createdAt: at(1) });
		await seedCheck([container("web", 20, 50), container("db", 50, 80)], { createdAt: at(600) });

		await repo.rollUp(day(0), day(1));

		const [row] = await findRows();
		expect(row?.docker?.containers).toEqual([
			{
				name: "db",
				cpuPct: { sum: 80, count: 2 },
				memoryUsedBytes: { sum: 140000, count: 2 },
				memoryPct: { sum: 140, count: 2 },
				minRestartCount: 0,
				maxRestartCount: 0,
			},
			{
				name: "web",
				cpuPct: { sum: 30, count: 2 },
				memoryUsedBytes: { sum: 90000, count: 2 },
				memoryPct: { sum: 90, count: 2 },
				minRestartCount: 0,
				maxRestartCount: 0,
			},
		]);
	});

	it("keeps the host summary next to the containers", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck([container("web", 10), container("db", 30)]);

		await repo.rollUp(day(0), day(1));

		const [row] = await findRows();
		expect(row?.docker?.running).toEqual({ sum: 2, count: 1 });
		expect(row?.docker?.containers?.map((item) => item.name)).toEqual(["db", "web"]);
	});

	it("records the lowest and the highest restart count of the day", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck([container("web", 10, 50, 3)], { createdAt: at(1) });
		await seedCheck([container("web", 10, 50, 7)], { createdAt: at(300) });
		await seedCheck([container("web", 10, 50, null)], { createdAt: at(600) });

		await repo.rollUp(day(0), day(1));

		const [row] = await findRows();
		expect(row?.docker?.containers?.[0]).toMatchObject({ name: "web", minRestartCount: 3, maxRestartCount: 7 });
	});

	it("leaves a metric that is missing or not a number out of its sum and its count", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck([container("web", 10)], { createdAt: at(1) });
		await seedCheck([container("web", null)], { createdAt: at(300) });

		await repo.rollUp(day(0), day(1));

		const [row] = await findRows();
		expect(row?.docker?.containers?.[0]).toMatchObject({ cpuPct: { sum: 10, count: 1 }, memoryPct: { sum: 100, count: 2 } });
	});

	it("gives a container that exists for part of the day an item for that day only", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck([container("web", 10), container("job", 90)], { createdAt: day(0, 1) });
		await seedCheck([container("web", 20)], { createdAt: day(0, 600) });
		await seedCheck([container("web", 30)], { createdAt: day(1, 1) });

		await repo.rollUp(day(0), day(2));

		const rows = await findRows();
		expect(rows.map((row) => row.docker?.containers?.map((item) => [item.name, item.cpuPct.count]))).toEqual([
			[
				["job", 1],
				["web", 2],
			],
			[["web", 1]],
		]);
	});

	it("keeps each monitor's containers apart", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck([container("web", 10)]);
		await seedCheck([container("web", 90)], {}, { monitorId: OTHER_MONITOR_ID });

		await repo.rollUp(day(0), day(1));

		expect((await findRows())[0]?.docker?.containers?.[0]?.cpuPct).toEqual({ sum: 10, count: 1 });
		expect((await findRows(OTHER_MONITOR_ID))[0]?.docker?.containers?.[0]?.cpuPct).toEqual({ sum: 90, count: 1 });
	});

	it("keeps degraded checks out of the containers", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck([container("web", 10)]);
		await seedCheck([container("web", 100), container("ghost", 100)], { egressStatus: "degraded" });

		await repo.rollUp(day(0), day(1));

		const [row] = await findRows();
		expect(row?.docker?.containers).toHaveLength(1);
		expect(row?.docker?.containers?.[0]).toMatchObject({ name: "web", cpuPct: { sum: 10, count: 1 } });
	});

	it("writes no container list when no check of the day has containers", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck([], { status: false, containers: undefined, containerSummary: undefined });

		await repo.rollUp(day(0), day(1));

		const [row] = await findRows();
		expect(row?.totalChecks).toBe(1);
		expect(row?.docker?.containers).toBeUndefined();
	});

	it("is idempotent and replaces the list when the day is rolled up again", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck([container("web", 10)]);
		await repo.rollUp(day(0), day(1));
		await repo.rollUp(day(0), day(1));

		await seedCheck([container("web", 30), container("db", 50)], { createdAt: at(5) });
		await repo.rollUp(day(0), day(1));

		const rows = await findRows();
		expect(rows).toHaveLength(1);
		expect(rows[0]?.docker?.containers?.map((item) => [item.name, item.cpuPct])).toEqual([
			["db", { sum: 50, count: 1 }],
			["web", { sum: 40, count: 2 }],
		]);
		expect(rows[0]?.docker?.running).toEqual({ sum: 3, count: 2 });
	});
});
