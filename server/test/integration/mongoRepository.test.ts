import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { MongoRepository } from "../../src/db/db.mongo.repository.base.ts";

class TestRepository extends MongoRepository {
	objectId = (id: string) => this.toObjectId(id);
	objectIds = (ids: string[]) => this.toObjectIds(ids);
	isDuplicateKey = (error: unknown) => this.isDuplicateKeyError(error);
	setExpireAfterSeconds = (collectionName: string, seconds: number | null) =>
		this.setCollectionExpireAfterSeconds(collectionName, seconds, "TestRepository");
	deleteBefore = (collection: mongoose.Collection, cutoff: Date, batchDays = 30) => this.deleteCreatedBefore(collection, cutoff, batchDays);
}

const TIME_SERIES = "mongo_repository_series";
const UNIQUE = "mongo_repository_unique";
const DAY_MS = 24 * 60 * 60 * 1000;

let mongod: MongoMemoryServer;
let series: mongoose.Collection;
let unique: mongoose.Collection;
const repository = new TestRepository();

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
	const db = mongoose.connection.db!;
	await db.createCollection(TIME_SERIES, { timeseries: { timeField: "createdAt", metaField: "metadata", granularity: "seconds" } });
	series = mongoose.connection.collection(TIME_SERIES);
	unique = mongoose.connection.collection(UNIQUE);
	await unique.createIndex({ name: 1 }, { unique: true });
}, 120_000);

afterAll(async () => {
	await mongoose.disconnect();
	await mongod.stop();
});

beforeEach(async () => {
	await series.deleteMany({});
	await unique.deleteMany({});
});

const readExpireAfterSeconds = async (): Promise<number | undefined> => {
	const [info] = await mongoose.connection.db!.listCollections({ name: TIME_SERIES }).toArray();
	const value = (info as { options?: { expireAfterSeconds?: unknown } }).options?.expireAfterSeconds;
	return value === undefined ? undefined : Number(value);
};

const seedAt = (createdAt: Date) => series.insertOne({ metadata: { source: "test" }, createdAt });
const remainingDates = async () => (await series.find({}).sort({ createdAt: 1 }).toArray()).map((doc) => (doc.createdAt as Date).toISOString());

describe("MongoRepository id conversion", () => {
	it("converts an id string to an ObjectId with the same value", () => {
		const id = new mongoose.Types.ObjectId().toString();

		const converted = repository.objectId(id);

		expect(converted).toBeInstanceOf(mongoose.Types.ObjectId);
		expect(converted.toString()).toBe(id);
	});

	it("converts a list of id strings, keeping the order", () => {
		const ids = [new mongoose.Types.ObjectId().toString(), new mongoose.Types.ObjectId().toString()];

		const converted = repository.objectIds(ids);

		expect(converted.map((id) => id.toString())).toEqual(ids);
		expect(repository.objectIds([])).toEqual([]);
	});

	it("throws on a string that is not an id, as the constructor does", () => {
		expect(() => repository.objectId("not-an-id")).toThrow();
	});
});

describe("MongoRepository.isDuplicateKeyError", () => {
	it("recognises the error MongoDB raises for a unique index", async () => {
		await unique.insertOne({ name: "taken" });

		const error = await unique.insertOne({ name: "taken" }).catch((caught: unknown) => caught);

		expect(repository.isDuplicateKey(error)).toBe(true);
	});

	it.each([
		{ label: "another database error", value: new mongoose.mongo.MongoServerError({ message: "not authorized", code: 13 }) },
		{ label: "a plain error", value: new Error("boom") },
		{ label: "null", value: null },
		{ label: "undefined", value: undefined },
		{ label: "a string", value: "E11000" },
	])("is false for $label", ({ value }) => {
		expect(repository.isDuplicateKey(value)).toBe(false);
	});
});

describe("MongoRepository.setCollectionExpireAfterSeconds", () => {
	it("sets, changes and removes the TTL of a collection", async () => {
		expect(await repository.setExpireAfterSeconds(TIME_SERIES, 2_592_000)).toBe(true);
		expect(await readExpireAfterSeconds()).toBe(2_592_000);

		expect(await repository.setExpireAfterSeconds(TIME_SERIES, 7_776_000)).toBe(true);
		expect(await readExpireAfterSeconds()).toBe(7_776_000);

		expect(await repository.setExpireAfterSeconds(TIME_SERIES, null)).toBe(true);
		expect(await readExpireAfterSeconds()).toBeUndefined();
	});

	it("returns false when the database refuses with Unauthorized", async () => {
		const db = mongoose.connection.db!;
		const original = db.command.bind(db);
		db.command = (async () => {
			throw new mongoose.mongo.MongoServerError({ message: "not authorized", code: 13, codeName: "Unauthorized" });
		}) as typeof db.command;

		try {
			expect(await repository.setExpireAfterSeconds(TIME_SERIES, 2_592_000)).toBe(false);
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
			await expect(repository.setExpireAfterSeconds(TIME_SERIES, 2_592_000)).rejects.toThrow("connection closed");
		} finally {
			db.command = original;
		}
	});
});

describe("MongoRepository.deleteCreatedBefore", () => {
	it("deletes documents older than the cutoff across several batches and keeps the rest", async () => {
		const now = new Date("2026-06-01T00:00:00.000Z");
		await seedAt(new Date(now.getTime() - 200 * DAY_MS));
		await seedAt(new Date(now.getTime() - 95 * DAY_MS));
		await seedAt(new Date(now.getTime() - 31 * DAY_MS));
		await seedAt(new Date(now.getTime() - 29 * DAY_MS));
		await seedAt(new Date(now.getTime() - DAY_MS));

		const deleted = await repository.deleteBefore(series, new Date(now.getTime() - 30 * DAY_MS));

		expect(deleted).toBe(3);
		expect(await remainingDates()).toEqual(["2026-05-03T00:00:00.000Z", "2026-05-31T00:00:00.000Z"]);
	});

	it("gives the same result whatever the batch size", async () => {
		const now = new Date("2026-06-01T00:00:00.000Z");
		for (const days of [120, 90, 60, 45, 10]) await seedAt(new Date(now.getTime() - days * DAY_MS));

		const deleted = await repository.deleteBefore(series, new Date(now.getTime() - 30 * DAY_MS), 1);

		expect(deleted).toBe(4);
		expect(await remainingDates()).toEqual(["2026-05-22T00:00:00.000Z"]);
	});

	it("keeps a document created exactly at the cutoff", async () => {
		const cutoff = new Date("2026-05-02T00:00:00.000Z");
		await seedAt(cutoff);
		await seedAt(new Date(cutoff.getTime() - 1000));

		await expect(repository.deleteBefore(series, cutoff)).resolves.toBe(1);

		expect(await remainingDates()).toEqual(["2026-05-02T00:00:00.000Z"]);
	});

	it("returns 0 when nothing is older than the cutoff, and on an empty collection", async () => {
		await expect(repository.deleteBefore(series, new Date("2026-05-02T00:00:00.000Z"))).resolves.toBe(0);
		await seedAt(new Date("2026-05-20T00:00:00.000Z"));

		await expect(repository.deleteBefore(series, new Date("2026-05-02T00:00:00.000Z"))).resolves.toBe(0);
		expect(await series.countDocuments()).toBe(1);
	});
});
