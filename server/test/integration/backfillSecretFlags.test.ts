import { describe, expect, it, beforeAll, afterAll, beforeEach } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { ProxyModel } from "../../src/domain/proxies/proxy.model.ts";
import { AppSettingsModel } from "../../src/domain/app-settings/app-settings.model.ts";
import { NotificationModel } from "../../src/domain/notifications/notification.model.ts";
import { backfillSecretFlags } from "../../src/db/migration/0019_backfillSecretFlags.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";

const logger = createMockLogger();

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
	await ProxyModel.collection.deleteMany({});
	await AppSettingsModel.collection.deleteMany({});
	await NotificationModel.collection.deleteMany({});
});

const BLANK_VALUES: [string, Record<string, unknown>][] = [
	["no value", {}],
	["an empty value", { value: "" }],
	["a value of only spaces", { value: "   " }],
	["a null value", { value: null }],
];

const withField = (field: string, fields: Record<string, unknown>) => {
	if (!("value" in fields)) return {};
	return { [field]: fields.value };
};

describe("0019_backfillSecretFlags", () => {
	describe("proxies", () => {
		it("flags a proxy that has a password", async () => {
			await ProxyModel.collection.insertOne({ name: "legacy", password: "proxy-password" });

			await backfillSecretFlags(logger);

			const doc = await ProxyModel.collection.findOne({ name: "legacy" });
			expect(doc?.passwordSet).toBe(true);
			expect(doc?.password).toBe("proxy-password");
		});

		it.each(BLANK_VALUES)("does not flag a proxy with %s", async (_label, fields) => {
			await ProxyModel.collection.insertOne({ name: "legacy", ...withField("password", fields) });

			await backfillSecretFlags(logger);

			const doc = await ProxyModel.collection.findOne({ name: "legacy" });
			expect(doc?.passwordSet).toBeUndefined();
		});

		it("flags only the proxies that have a password", async () => {
			await ProxyModel.collection.insertMany([{ name: "with", password: "one" }, { name: "without" }, { name: "also-with", password: "two" }]);

			await backfillSecretFlags(logger);

			const flagged = await ProxyModel.collection.find({ passwordSet: true }).toArray();
			expect(flagged.map((doc) => doc.name).sort()).toEqual(["also-with", "with"]);
		});

		it("leaves updatedAt alone", async () => {
			const updatedAt = new Date("2025-01-01T00:00:00Z");
			await ProxyModel.collection.insertOne({ name: "legacy", password: "proxy-password", updatedAt });

			await backfillSecretFlags(logger);

			const doc = await ProxyModel.collection.findOne({ name: "legacy" });
			expect(doc?.updatedAt).toEqual(updatedAt);
		});
	});

	describe("settings", () => {
		it("flags both secrets when both are stored", async () => {
			await AppSettingsModel.collection.insertOne({ pagespeedApiKey: "pagespeed-key", systemEmailPassword: "email-password" });

			await backfillSecretFlags(logger);

			const doc = await AppSettingsModel.collection.findOne({});
			expect(doc?.pagespeedKeySet).toBe(true);
			expect(doc?.emailPasswordSet).toBe(true);
			expect(doc?.pagespeedApiKey).toBe("pagespeed-key");
			expect(doc?.systemEmailPassword).toBe("email-password");
		});

		it("flags only the PageSpeed key when only it is stored", async () => {
			await AppSettingsModel.collection.insertOne({ pagespeedApiKey: "pagespeed-key" });

			await backfillSecretFlags(logger);

			const doc = await AppSettingsModel.collection.findOne({});
			expect(doc?.pagespeedKeySet).toBe(true);
			expect(doc?.emailPasswordSet).toBeUndefined();
		});

		it("flags only the email password when only it is stored", async () => {
			await AppSettingsModel.collection.insertOne({ systemEmailPassword: "email-password" });

			await backfillSecretFlags(logger);

			const doc = await AppSettingsModel.collection.findOne({});
			expect(doc?.pagespeedKeySet).toBeUndefined();
			expect(doc?.emailPasswordSet).toBe(true);
		});

		it.each(BLANK_VALUES)("does not flag settings with %s for either secret", async (_label, fields) => {
			await AppSettingsModel.collection.insertOne({ ...withField("pagespeedApiKey", fields), ...withField("systemEmailPassword", fields) });

			await backfillSecretFlags(logger);

			const doc = await AppSettingsModel.collection.findOne({});
			expect(doc?.pagespeedKeySet).toBeUndefined();
			expect(doc?.emailPasswordSet).toBeUndefined();
		});
	});

	describe("notification channels", () => {
		it.each([
			["accessToken", "accessTokenSet", "bot-token"],
			["webhookUrl", "webhookUrlSet", "https://hooks.example.com/services/T000/B000"],
			["topic", "topicSet", "alerts-topic"],
		])("flags a channel that has %s with %s alone", async (field, flag, value) => {
			await NotificationModel.collection.insertOne({ notificationName: "legacy", [field]: value });

			await backfillSecretFlags(logger);

			const doc = await NotificationModel.collection.findOne({ notificationName: "legacy" });
			const flags = { accessTokenSet: doc?.accessTokenSet, webhookUrlSet: doc?.webhookUrlSet, topicSet: doc?.topicSet };
			expect(flags).toEqual({ accessTokenSet: undefined, webhookUrlSet: undefined, topicSet: undefined, [flag]: true });
			expect(doc?.[field]).toBe(value);
		});

		it("flags every secret an ntfy channel has", async () => {
			await NotificationModel.collection.insertOne({ notificationName: "ntfy", type: "ntfy", topic: "alerts-topic", accessToken: "ntfy-token" });

			await backfillSecretFlags(logger);

			const doc = await NotificationModel.collection.findOne({ notificationName: "ntfy" });
			expect(doc?.topicSet).toBe(true);
			expect(doc?.accessTokenSet).toBe(true);
			expect(doc?.webhookUrlSet).toBeUndefined();
		});

		it("does not flag the empty access token an old webhook form saved", async () => {
			await NotificationModel.collection.insertOne({ notificationName: "slack", webhookUrl: "https://hooks.example.com/x", accessToken: "" });

			await backfillSecretFlags(logger);

			const doc = await NotificationModel.collection.findOne({ notificationName: "slack" });
			expect(doc?.webhookUrlSet).toBe(true);
			expect(doc?.accessTokenSet).toBeUndefined();
		});

		it("does not flag a channel that has only an address", async () => {
			await NotificationModel.collection.insertOne({ notificationName: "email", type: "email", address: "ops@example.com" });

			await backfillSecretFlags(logger);

			const doc = await NotificationModel.collection.findOne({ notificationName: "email" });
			expect(doc?.accessTokenSet).toBeUndefined();
			expect(doc?.webhookUrlSet).toBeUndefined();
			expect(doc?.topicSet).toBeUndefined();
		});
	});

	it("can run twice", async () => {
		await ProxyModel.collection.insertOne({ name: "legacy", password: "proxy-password" });
		await AppSettingsModel.collection.insertOne({ pagespeedApiKey: "pagespeed-key" });
		await NotificationModel.collection.insertOne({ notificationName: "legacy", accessToken: "bot-token" });

		await backfillSecretFlags(logger);
		const before = {
			proxy: await ProxyModel.collection.findOne({}),
			settings: await AppSettingsModel.collection.findOne({}),
			channel: await NotificationModel.collection.findOne({}),
		};
		await backfillSecretFlags(logger);
		const after = {
			proxy: await ProxyModel.collection.findOne({}),
			settings: await AppSettingsModel.collection.findOne({}),
			channel: await NotificationModel.collection.findOne({}),
		};

		expect(after).toEqual(before);
		expect(after.proxy?.passwordSet).toBe(true);
	});

	it("does nothing on an empty database", async () => {
		await expect(backfillSecretFlags(logger)).resolves.toBeUndefined();
	});

	it("logs and rethrows when an update fails", async () => {
		const failing = createMockLogger();
		await mongoose.disconnect();

		try {
			await expect(backfillSecretFlags(failing)).rejects.toThrow();
		} finally {
			await mongoose.connect(mongod.getUri());
		}
	});
});
