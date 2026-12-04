import { describe, expect, it, beforeAll, afterAll, beforeEach } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import MongoGeoChecksRepository from "../../src/domain/geo-checks/geo-check.repository.mongo.ts";
import { GeoCheckModel } from "../../src/domain/geo-checks/geo-check.model.ts";

let mongod: MongoMemoryServer;
let repository: MongoGeoChecksRepository;

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
	await GeoCheckModel.createCollection();
	repository = new MongoGeoChecksRepository();
}, 120_000);

afterAll(async () => {
	await mongoose.disconnect();
	await mongod.stop();
});

beforeEach(async () => {
	await GeoCheckModel.deleteMany({});
});

const readExpireAfterSeconds = async (): Promise<number | undefined> => {
	const [info] = await mongoose.connection.db!.listCollections({ name: GeoCheckModel.collection.collectionName }).toArray();
	const value = (info as { options?: { expireAfterSeconds?: unknown } }).options?.expireAfterSeconds;
	return value === undefined ? undefined : Number(value);
};

const DAY_MS = 24 * 60 * 60 * 1000;
const MONITOR_ID = new mongoose.Types.ObjectId();
const seedAt = (createdAt: Date) =>
	GeoCheckModel.collection.insertOne({
		metadata: { monitorId: MONITOR_ID, teamId: new mongoose.Types.ObjectId(), type: "http" },
		results: [],
		createdAt,
	});
const remainingDates = async () => (await GeoCheckModel.find({}).sort({ createdAt: 1 }).lean()).map((doc) => doc.createdAt.toISOString());

describe("MongoGeoChecksRepository.setExpireAfterSeconds", () => {
	it("leaves a collection without a TTL untouched when turned off", async () => {
		const applied = await repository.setExpireAfterSeconds(null);

		expect(applied).toBe(true);
		expect(await readExpireAfterSeconds()).toBeUndefined();
	});

	it("sets, changes and removes the TTL", async () => {
		expect(await repository.setExpireAfterSeconds(2_592_000)).toBe(true);
		expect(await readExpireAfterSeconds()).toBe(2_592_000);

		expect(await repository.setExpireAfterSeconds(7_776_000)).toBe(true);
		expect(await readExpireAfterSeconds()).toBe(7_776_000);

		expect(await repository.setExpireAfterSeconds(null)).toBe(true);
		expect(await readExpireAfterSeconds()).toBeUndefined();
	});

	it("returns false when the database refuses with Unauthorized", async () => {
		const db = mongoose.connection.db!;
		const original = db.command.bind(db);
		db.command = (async () => {
			throw new mongoose.mongo.MongoServerError({ message: "not authorized", code: 13, codeName: "Unauthorized" });
		}) as typeof db.command;

		try {
			expect(await repository.setExpireAfterSeconds(2_592_000)).toBe(false);
		} finally {
			db.command = original;
		}
	});

	it("rethrows any other database error", async () => {
		const db = mongoose.connection.db!;
		const original = db.command.bind(db);
		db.command = (async () => {
			throw new Error("connection closed");
		}) as typeof db.command;

		try {
			await expect(repository.setExpireAfterSeconds(2_592_000)).rejects.toThrow("connection closed");
		} finally {
			db.command = original;
		}
	});
});

describe("MongoGeoChecksRepository.deleteOlderThan", () => {
	it("deletes geo checks older than the cutoff and keeps the rest", async () => {
		const now = new Date("2026-06-01T00:00:00.000Z");
		await seedAt(new Date(now.getTime() - 200 * DAY_MS));
		await seedAt(new Date(now.getTime() - 95 * DAY_MS));
		await seedAt(new Date(now.getTime() - 31 * DAY_MS));
		await seedAt(new Date(now.getTime() - 29 * DAY_MS));
		await seedAt(new Date(now.getTime() - DAY_MS));

		const deleted = await repository.deleteOlderThan(new Date(now.getTime() - 30 * DAY_MS));

		expect(deleted).toBe(3);
		expect(await remainingDates()).toEqual(["2026-05-03T00:00:00.000Z", "2026-05-31T00:00:00.000Z"]);
	});

	it("keeps a geo check created exactly at the cutoff", async () => {
		const cutoff = new Date("2026-05-02T00:00:00.000Z");
		await seedAt(cutoff);
		await seedAt(new Date(cutoff.getTime() - 1000));

		await expect(repository.deleteOlderThan(cutoff)).resolves.toBe(1);

		expect(await remainingDates()).toEqual(["2026-05-02T00:00:00.000Z"]);
	});

	it("deletes nothing when no geo check is older than the cutoff", async () => {
		await seedAt(new Date("2026-05-20T00:00:00.000Z"));

		await expect(repository.deleteOlderThan(new Date("2026-05-02T00:00:00.000Z"))).resolves.toBe(0);
		expect(await GeoCheckModel.countDocuments()).toBe(1);
	});

	it("returns 0 on an empty collection", async () => {
		await expect(repository.deleteOlderThan(new Date())).resolves.toBe(0);
	});
});
