import { describe, expect, it, beforeAll, afterAll, beforeEach } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { UserModel } from "../../src/domain/users/user.model.ts";
import { backfillUserNotificationsSeenAt } from "../../src/db/migration/0017_backfillUserNotificationsSeenAt.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";

const logger = createMockLogger();
const CREATED_AT = new Date("2026-01-01T00:00:00.000Z");

let mongod: MongoMemoryServer;

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
}, 120_000);

afterAll(async () => {
	await mongoose.disconnect();
	await mongod.stop();
});

beforeEach(async () => {
	await UserModel.collection.deleteMany({});
});

const insertLegacyUser = async (email: string, fields: Record<string, unknown> = {}) => {
	await UserModel.collection.insertOne({ email, createdAt: CREATED_AT, updatedAt: CREATED_AT, ...fields });
};

describe("0017_backfillUserNotificationsSeenAt", () => {
	it("sets the time to now on a user who has none", async () => {
		await insertLegacyUser("ada@example.com");
		const before = Date.now();

		await backfillUserNotificationsSeenAt(logger);

		const doc = await UserModel.collection.findOne({ email: "ada@example.com" });
		expect(doc?.notificationsSeenAt).toBeInstanceOf(Date);
		expect(doc?.notificationsSeenAt.getTime()).toBeGreaterThanOrEqual(before);
		expect(doc?.notificationsSeenAt.getTime()).toBeLessThanOrEqual(Date.now());
	});

	it("keeps the time of a user who already has one", async () => {
		const seenAt = new Date("2026-06-01T12:00:00.000Z");
		await insertLegacyUser("ada@example.com", { notificationsSeenAt: seenAt });

		await backfillUserNotificationsSeenAt(logger);

		const doc = await UserModel.collection.findOne({ email: "ada@example.com" });
		expect(doc?.notificationsSeenAt).toEqual(seenAt);
	});

	it("does not change when the user was last updated", async () => {
		await insertLegacyUser("ada@example.com");

		await backfillUserNotificationsSeenAt(logger);

		const doc = await UserModel.collection.findOne({ email: "ada@example.com" });
		expect(doc?.updatedAt).toEqual(CREATED_AT);
	});

	it("gives every user without a time the same time", async () => {
		await insertLegacyUser("ada@example.com");
		await insertLegacyUser("grace@example.com");

		await backfillUserNotificationsSeenAt(logger);

		const docs = await UserModel.collection.find({}).toArray();
		expect(docs).toHaveLength(2);
		expect(docs[0]?.notificationsSeenAt).toEqual(docs[1]?.notificationsSeenAt);
	});

	it("changes nothing when run a second time", async () => {
		await insertLegacyUser("ada@example.com");
		await backfillUserNotificationsSeenAt(logger);
		const first = await UserModel.collection.findOne({ email: "ada@example.com" });

		await backfillUserNotificationsSeenAt(logger);

		const second = await UserModel.collection.findOne({ email: "ada@example.com" });
		expect(second?.notificationsSeenAt).toEqual(first?.notificationsSeenAt);
	});
});

describe("a new user", () => {
	it("starts with no time stored", async () => {
		const user = await UserModel.create({ firstName: "Ada", lastName: "Lovelace", email: "ada@example.com", password: "hashed" });

		const stored = await UserModel.collection.findOne({ _id: user._id });
		expect(stored).not.toHaveProperty("notificationsSeenAt");
	});

	it("reads as having no time until one is stored", async () => {
		const user = await UserModel.create({ firstName: "Ada", lastName: "Lovelace", email: "ada@example.com", password: "hashed" });

		const read = await UserModel.findById(user._id);

		expect(read?.notificationsSeenAt).toBeUndefined();
	});
});
