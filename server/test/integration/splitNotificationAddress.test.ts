import { describe, expect, it, beforeAll, afterAll, beforeEach } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { NotificationModel } from "../../src/domain/notifications/notification.model.ts";
import { WebhookUrlChannels } from "../../src/domain/notifications/notification.type.ts";
import { splitNotificationAddress } from "../../src/db/migration/0018_splitNotificationAddress.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";

const logger = createMockLogger();
const WEBHOOK_URL = "https://hooks.example.com/services/T000/B000";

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
	await NotificationModel.collection.deleteMany({});
});

const insert = (fields: Record<string, unknown>) => NotificationModel.collection.insertOne({ notificationName: "channel", ...fields });

const stored = async () => {
	const doc = await NotificationModel.collection.findOne({ notificationName: "channel" });
	return { address: doc?.address, webhookUrl: doc?.webhookUrl, accessToken: doc?.accessToken };
};

describe("0018_splitNotificationAddress", () => {
	it.each(WebhookUrlChannels)("moves a %s channel's address to webhookUrl", async (type) => {
		await insert({ type, address: WEBHOOK_URL });

		await splitNotificationAddress(logger);

		expect(await stored()).toEqual({ address: undefined, webhookUrl: WEBHOOK_URL, accessToken: undefined });
	});

	it("moves a PagerDuty channel's address to accessToken", async () => {
		await insert({ type: "pager_duty", address: "R01KEY" });

		await splitNotificationAddress(logger);

		expect(await stored()).toEqual({ address: undefined, webhookUrl: undefined, accessToken: "R01KEY" });
	});

	it("replaces the empty accessToken an old PagerDuty channel stored", async () => {
		await insert({ type: "pager_duty", address: "R01KEY", accessToken: "" });

		await splitNotificationAddress(logger);

		expect(await stored()).toEqual({ address: undefined, webhookUrl: undefined, accessToken: "R01KEY" });
	});

	it.each([
		["email", "alerts@example.com"],
		["telegram", "-1001234567890"],
		["pushover", "u1234567890abcdef"],
		["signalgrid", "ops-channel"],
		["ntfy", "https://ntfy.example.com"],
	])("leaves a %s channel's address where it is", async (type, address) => {
		await insert({ type, address, accessToken: "token" });

		await splitNotificationAddress(logger);

		expect(await stored()).toEqual({ address, webhookUrl: undefined, accessToken: "token" });
	});

	it.each([["matrix"], ["twilio"]])("leaves a %s channel, which has no address, unchanged", async (type) => {
		await insert({ type, accessToken: "token" });

		await splitNotificationAddress(logger);

		expect(await stored()).toEqual({ address: undefined, webhookUrl: undefined, accessToken: "token" });
	});

	it("leaves a webhook channel that has no address unchanged", async () => {
		await insert({ type: "slack" });

		await splitNotificationAddress(logger);

		expect(await stored()).toEqual({ address: undefined, webhookUrl: undefined, accessToken: undefined });
	});

	it("does not overwrite a webhookUrl when run a second time", async () => {
		await insert({ type: "slack", address: WEBHOOK_URL });

		await splitNotificationAddress(logger);
		await splitNotificationAddress(logger);

		expect(await stored()).toEqual({ address: undefined, webhookUrl: WEBHOOK_URL, accessToken: undefined });
	});

	it("moves every channel that needs it and no other", async () => {
		await NotificationModel.collection.insertMany([
			{ notificationName: "slack", type: "slack", address: WEBHOOK_URL },
			{ notificationName: "discord", type: "discord", address: WEBHOOK_URL },
			{ notificationName: "pager", type: "pager_duty", address: "R01KEY" },
			{ notificationName: "email", type: "email", address: "alerts@example.com" },
		]);

		await splitNotificationAddress(logger);

		const withAddress = await NotificationModel.collection.find({ address: { $exists: true } }).toArray();
		expect(withAddress.map((doc) => doc.notificationName)).toEqual(["email"]);
	});
});
