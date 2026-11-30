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

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const DAY_START = new Date("2026-03-10T00:00:00.000Z");
const INTERVALS = [{ monitorId: MONITOR_ID.toString(), intervalMs: MINUTE_MS }];
const at = (minutes: number) => new Date(DAY_START.getTime() + minutes * MINUTE_MS);

type Reading = {
	cpuUsage?: number | null;
	temperature?: (number | null)[] | null;
	counter?: number;
	disks?: string[];
	raid?: { state: string | null; degraded: number | null; syncAction: string | null } | null;
};

const reading = ({ cpuUsage = 0.5, temperature = [40, 50], counter = 0, disks = ["/dev/sda1"], raid = null }: Reading = {}) => ({
	cpu: { physical_core: 4, logical_core: 8, frequency: 4800, current_frequency: 3000, temperature, usage_percent: cpuUsage },
	memory: { total_bytes: 1000, available_bytes: 600, used_bytes: 400, usage_percent: 0.4 },
	disk: disks.map((device) => ({
		device,
		mountpoint: `/mnt${device}`,
		used_bytes: 100 + counter,
		free_bytes: 900,
		usage_percent: 0.1,
		used_inodes: 10,
		free_inodes: 90,
		inodes_usage_percent: 0.1,
		read_bytes: counter,
		write_bytes: counter * 2,
		read_time: counter / 10,
		write_time: counter / 20,
	})),
	net: [
		{
			name: "eth0",
			bytes_sent: counter,
			bytes_recv: counter * 3,
			packets_sent: counter / 10,
			packets_recv: counter / 5,
			err_in: 0,
			err_out: 0,
			drop_in: counter / 100,
			drop_out: 0,
			fifo_in: 0,
			fifo_out: 0,
		},
	],
	raid: raid ? [{ device: "md0", level: "raid1", state: raid.state, degraded_disks: raid.degraded, sync_action: raid.syncAction }] : [],
});

const seedCheck = (createdAt: Date, payload: Record<string, unknown>, metadata: Record<string, unknown> = {}) =>
	CheckModel.collection.insertOne({
		metadata: { monitorId: MONITOR_ID, teamId: TEAM_ID, type: "hardware", ...metadata },
		status: true,
		responseTime: 100,
		createdAt,
		...payload,
	});

const rollUp = (repo: MongoCheckRollupsRepository, intervals = INTERVALS) =>
	repo.rollUp(new Date(DAY_START.getTime() - DAY_MS), new Date(DAY_START.getTime() + 2 * DAY_MS), intervals);

const findRows = (bucketMinutes: number, monitorId = MONITOR_ID) =>
	CheckRollupModel.find({ monitorId, bucketMinutes }).sort({ bucketStart: 1 }).lean();

type Pair = Record<string, number>;
type Item = Record<string, unknown>;

const addPair = (total: Pair | undefined, pair: Pair): Pair =>
	Object.fromEntries(Object.entries(pair).map(([key, value]) => [key, (total?.[key] ?? 0) + value]));

const addItems = (rows: Item[][], identity: string[]): Item[] => {
	const byIdentity = new Map<string, Item>();
	for (const item of rows.flat()) {
		const key = identity.map((name) => item[name]).join("|");
		const total = byIdentity.get(key) ?? Object.fromEntries(identity.map((name) => [name, item[name]]));
		for (const [name, value] of Object.entries(item)) {
			if (identity.includes(name)) continue;
			total[name] = addPair(total[name] as Pair | undefined, value as Pair);
		}
		byIdentity.set(key, total);
	}
	return [...byIdentity.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, item]) => item);
};

const rounded = (value: unknown): unknown => {
	if (typeof value === "number") return Math.round(value * 1e6) / 1e6;
	if (Array.isArray(value)) return value.map(rounded);
	if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, rounded(inner)]));
	return value;
};

describe("MongoCheckRollupsRepository.compactDay hardware block", () => {
	it("adds up every level, disk and interface value of the day's 15-minute rows", async () => {
		const repo = new MongoCheckRollupsRepository();
		for (let minute = 0; minute < 180; minute += 1) {
			await seedCheck(at(minute), reading({ cpuUsage: 0.2 + (minute % 7) / 10, counter: minute * 100, disks: ["/dev/sda1", "/dev/sdb1"] }));
		}
		for (let minute = 900; minute < 960; minute += 1) {
			await seedCheck(at(minute), reading({ cpuUsage: null, counter: 50 + (minute - 900) * 30, disks: ["/dev/sda1", "/dev/sdb1"] }));
		}
		await rollUp(repo);
		const fine = await findRows(15);
		const levelNames = ["cpuUsage", "cpuCurrentFrequency", "memoryUsedBytes", "memoryAvailableBytes", "memoryUsage"] as const;
		const expectedLevels = Object.fromEntries(
			levelNames.map((name) => [name, fine.reduce<Pair | undefined>((total, row) => addPair(total, row.hardware![name]), undefined)])
		);
		const expectedDisks = addItems(
			fine.map((row) => row.hardware!.disks as unknown as Item[]),
			["device", "mountpoint"]
		);
		const expectedInterfaces = addItems(
			fine.map((row) => row.hardware!.interfaces as unknown as Item[]),
			["name"]
		);

		await repo.compactDay(DAY_START);

		const [daily] = await findRows(1440);
		expect(fine).toHaveLength(16);
		expect(daily?.totalChecks).toBe(240);
		expect(rounded(Object.fromEntries(levelNames.map((name) => [name, daily?.hardware?.[name]])))).toEqual(rounded(expectedLevels));
		expect(daily?.hardware?.cpuUsage.count).toBe(180);
		expect(rounded(daily?.hardware?.disks)).toEqual(rounded(expectedDisks));
		expect(rounded(daily?.hardware?.interfaces)).toEqual(rounded(expectedInterfaces));
		expect(daily?.hardware?.disks?.map((disk) => disk.device)).toEqual(["/dev/sda1", "/dev/sdb1"]);
		expect(daily?.hardware?.interfaces?.[0]?.bytesSent.change).toBeGreaterThan(0);
		expect(await findRows(15)).toHaveLength(0);
	});

	it("adds temperatures by sensor position when the number of sensors changes during the day", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck(at(1), reading({ temperature: [40, 50] }));
		await seedCheck(at(2), reading({ temperature: [42, null] }));
		await seedCheck(at(600), reading({ temperature: [44, 54, 64] }));
		await seedCheck(at(900), reading({ temperature: null }));
		await rollUp(repo);

		await repo.compactDay(DAY_START);

		const [daily] = await findRows(1440);
		expect(daily?.hardware?.temperature).toEqual([
			{ sum: 126, count: 3 },
			{ sum: 104, count: 2 },
			{ sum: 64, count: 1 },
		]);
	});

	it("writes an empty temperature list when no reading has sensors", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck(at(1), reading({ temperature: null }));
		await seedCheck(at(600), reading({ temperature: [] }));
		await rollUp(repo);

		await repo.compactDay(DAY_START);

		const [daily] = await findRows(1440);
		expect(daily?.hardware?.temperature).toEqual([]);
		expect(daily?.hardware?.memoryUsage).toEqual({ sum: 0.8, count: 2 });
	});

	it("keeps a disk that is present for only part of the day", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck(at(1), reading({ counter: 0, disks: ["/dev/sdb1", "/dev/sda1"] }));
		await seedCheck(at(2), reading({ counter: 100, disks: ["/dev/sdb1", "/dev/sda1"] }));
		await seedCheck(at(600), reading({ counter: 5000, disks: ["/dev/sda1"] }));
		await seedCheck(at(601), reading({ counter: 5200, disks: ["/dev/sda1"] }));
		await rollUp(repo);

		await repo.compactDay(DAY_START);

		const [daily] = await findRows(1440);
		const disks = daily?.hardware?.disks ?? [];
		expect(disks.map((disk) => [disk.device, disk.mountpoint])).toEqual([
			["/dev/sda1", "/mnt/dev/sda1"],
			["/dev/sdb1", "/mnt/dev/sdb1"],
		]);
		expect(disks[0]).toMatchObject({ usage: { count: 4 }, readBytes: { change: 300, seconds: 120 } });
		expect(disks[1]).toMatchObject({ usage: { count: 2 }, readBytes: { change: 100, seconds: 60 } });
	});

	it("takes the union of RAID states and the largest number of degraded disks", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck(at(1), reading({ raid: { state: "clean", degraded: 0, syncAction: "idle" } }));
		await seedCheck(at(300), reading({ raid: { state: "degraded", degraded: 2, syncAction: "recover" } }));
		await seedCheck(at(600), reading({ raid: { state: "clean", degraded: 1, syncAction: "idle" } }));
		await seedCheck(at(900), reading({ raid: { state: null, degraded: null, syncAction: null } }));
		await rollUp(repo);

		await repo.compactDay(DAY_START);

		const [daily] = await findRows(1440);
		const [array] = daily?.hardware?.raid ?? [];
		expect(daily?.hardware?.raid).toHaveLength(1);
		expect(array?.device).toBe("md0");
		expect([...(array?.states ?? [])].sort()).toEqual(["clean", "degraded"]);
		expect([...(array?.syncActions ?? [])].sort()).toEqual(["idle", "recover"]);
		expect(array?.maxDegradedDisks).toBe(2);
	});

	it("leaves the lists out when the day's rows have none", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck(at(1), reading());
		await seedCheck(at(600), reading());
		await rollUp(repo, []);

		await repo.compactDay(DAY_START);

		const [daily] = await findRows(1440);
		expect(daily?.hardware?.cpuUsage).toEqual({ sum: 1, count: 2 });
		expect(daily?.hardware?.disks).toBeUndefined();
		expect(daily?.hardware?.interfaces).toBeUndefined();
		expect(daily?.hardware?.raid).toBeUndefined();
	});

	it("gives a hardware block only to monitors whose rows have one", async () => {
		const repo = new MongoCheckRollupsRepository();
		await seedCheck(at(1), reading());
		await seedCheck(at(5), {}, { monitorId: OTHER_MONITOR_ID, type: "http" });
		await rollUp(repo);

		await repo.compactDay(DAY_START);

		const [mine] = await findRows(1440);
		const [other] = await findRows(1440, OTHER_MONITOR_ID);
		expect(mine?.hardware?.cpuUsage).toEqual({ sum: 0.5, count: 1 });
		expect(other?.totalChecks).toBe(1);
		expect(other?.hardware).toBeUndefined();
	});

	it("writes the same hardware block when the day is compacted again before its 15-minute rows are deleted", async () => {
		const repo = new MongoCheckRollupsRepository();
		for (let minute = 0; minute < 40; minute += 1) {
			await seedCheck(at(minute), reading({ counter: minute * 10, raid: { state: "clean", degraded: 0, syncAction: "idle" } }));
		}
		await rollUp(repo);
		const fineRows = await CheckRollupModel.collection.find({ bucketMinutes: 15 }).toArray();
		await repo.compactDay(DAY_START);
		const [first] = await findRows(1440);
		await CheckRollupModel.collection.insertMany(fineRows);

		await repo.compactDay(DAY_START);

		const [second] = await findRows(1440);
		expect(second?.hardware).toEqual(first?.hardware);
		expect(second?.hardware?.cpuUsage.count).toBe(40);
		expect(await findRows(15)).toHaveLength(0);
	});
});
