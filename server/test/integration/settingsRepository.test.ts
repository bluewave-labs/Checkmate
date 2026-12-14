import { describe, expect, it, beforeAll, afterAll, beforeEach } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import MongoSettingsRepository from "../../src/domain/app-settings/app-settings.repository.mongo.ts";
import { AppSettingsModel } from "../../src/domain/app-settings/app-settings.model.ts";

// ── Real-Mongo harness ─────────────────────────────────────────────────────────
// "Generated once per database" rests on a conditional update: only the first writer
// sets the id and every other caller reads it back. That is MongoDB filter semantics,
// so it needs a live engine.

let mongod: MongoMemoryServer;

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
	await AppSettingsModel.init();
}, 120_000);

afterAll(async () => {
	await mongoose.disconnect();
	await mongod.stop();
});

beforeEach(async () => {
	await AppSettingsModel.deleteMany({});
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("MongoSettingsRepository", () => {
	const repo = new MongoSettingsRepository();

	describe("rollupTTL", () => {
		it("defaults to 365 days on new settings", async () => {
			const created = await repo.create({});

			expect(created.rollupTTL).toBe(365);
		});

		it("reads 365 days from settings saved before the field existed", async () => {
			await AppSettingsModel.collection.insertOne({ singleton: true, version: 2, checkTTL: 30, language: "gb" });

			const settings = await repo.findSingleton();

			expect(settings?.rollupTTL).toBe(365);
		});

		it("stores and returns an updated value", async () => {
			await repo.create({});

			const updated = await repo.update({ rollupTTL: 366 });

			expect(updated.rollupTTL).toBe(366);
			expect((await repo.findSingleton())?.rollupTTL).toBe(366);
		});
	});

	describe("findOrCreateTelemetryInstanceId", () => {
		it("creates a uuid on first call and returns the same one afterwards", async () => {
			await AppSettingsModel.create({});

			const first = await repo.findOrCreateTelemetryInstanceId();
			const second = await repo.findOrCreateTelemetryInstanceId();

			expect(first).toMatch(UUID);
			expect(second).toBe(first);
		});

		it("persists the id on the settings singleton", async () => {
			await AppSettingsModel.create({});

			const id = await repo.findOrCreateTelemetryInstanceId();

			const doc = await AppSettingsModel.findOne({ singleton: true }).lean();
			expect(doc?.telemetryInstanceId).toBe(id);
		});

		it("returns one id to concurrent callers", async () => {
			await AppSettingsModel.create({});

			const ids = await Promise.all(Array.from({ length: 5 }, () => repo.findOrCreateTelemetryInstanceId()));

			expect(new Set(ids).size).toBe(1);
			expect(ids[0]).toMatch(UUID);
		});

		it("never overwrites an existing id", async () => {
			await AppSettingsModel.create({ telemetryInstanceId: "existing-id" });

			expect(await repo.findOrCreateTelemetryInstanceId()).toBe("existing-id");
		});

		it("returns null when the settings singleton does not exist", async () => {
			expect(await repo.findOrCreateTelemetryInstanceId()).toBeNull();
		});
	});

	describe("mcpEnabled", () => {
		it("is off on new settings", async () => {
			const created = await repo.create({});

			expect(created.mcpEnabled).toBe(false);
		});

		it("reads as off from settings saved before the field existed", async () => {
			await AppSettingsModel.collection.insertOne({ singleton: true, version: 2, checkTTL: 30, language: "gb" });

			expect((await repo.findSingleton())?.mcpEnabled).toBe(false);
		});

		it("stores and returns a change, and leaves the other settings alone", async () => {
			await repo.create({});
			await repo.update({ checkTTL: 45 });

			const on = await repo.update({ mcpEnabled: true });
			const off = await repo.update({ mcpEnabled: false });

			expect(on.mcpEnabled).toBe(true);
			expect(on.checkTTL).toBe(45);
			expect(off.mcpEnabled).toBe(false);
			expect((await repo.findSingleton())?.mcpEnabled).toBe(false);
		});
	});

	describe("egressCheckTargets", () => {
		// Stored empty so the probe falls back to whatever DEFAULT_EGRESS_TARGETS is at the time, not a copy from install day
		it("stores and returns an empty list on a new settings document", async () => {
			await repo.create({ singleton: true });

			const raw = await AppSettingsModel.findOne({ singleton: true }).lean();
			expect(raw?.egressCheckTargets).toEqual([]);
			expect((await repo.findSingleton())?.egressCheckTargets).toEqual([]);
		});

		it("returns an empty list when the stored document has no targets field", async () => {
			await AppSettingsModel.collection.insertOne({ singleton: true });

			expect((await repo.findSingleton())?.egressCheckTargets).toEqual([]);
		});
	});

	describe("secrets", () => {
		const SECRETS = { pagespeedApiKey: "pagespeed-key", systemEmailPassword: "email-password" };
		const FLAGS = { pagespeedKeySet: true, emailPasswordSet: true };

		it("reads new settings with both flags false and neither secret", async () => {
			const created = await repo.create({});

			expect(created.pagespeedKeySet).toBe(false);
			expect(created.emailPasswordSet).toBe(false);
			expect(created).not.toHaveProperty("pagespeedApiKey");
			expect(created).not.toHaveProperty("systemEmailPassword");
		});

		it("returns the flags and neither secret from update", async () => {
			await repo.create({});

			const updated = await repo.update({ ...SECRETS, ...FLAGS });

			expect(updated.pagespeedKeySet).toBe(true);
			expect(updated.emailPasswordSet).toBe(true);
			expect(updated).not.toHaveProperty("pagespeedApiKey");
			expect(updated).not.toHaveProperty("systemEmailPassword");
		});

		it("returns the flags and neither secret from findSingleton", async () => {
			await repo.create({});
			await repo.update({ ...SECRETS, ...FLAGS });

			const settings = await repo.findSingleton();

			expect(settings?.pagespeedKeySet).toBe(true);
			expect(settings?.emailPasswordSet).toBe(true);
			expect(settings).not.toHaveProperty("pagespeedApiKey");
			expect(settings).not.toHaveProperty("systemEmailPassword");
		});

		it("stores the secrets it does not return", async () => {
			await repo.create({});
			await repo.update({ ...SECRETS, ...FLAGS });

			const doc = await AppSettingsModel.collection.findOne({ singleton: true });

			expect(doc?.pagespeedApiKey).toBe("pagespeed-key");
			expect(doc?.systemEmailPassword).toBe("email-password");
		});

		it("does not load the secrets in an ordinary model query", async () => {
			await repo.create({});
			await repo.update({ ...SECRETS, ...FLAGS });

			const doc = await AppSettingsModel.findOne({ singleton: true });

			expect(doc?.pagespeedApiKey).toBeUndefined();
			expect(doc?.systemEmailPassword).toBeUndefined();
		});

		it("finds each stored secret", async () => {
			await repo.create({});
			await repo.update({ ...SECRETS, ...FLAGS });

			expect(await repo.findPagespeedApiKey()).toBe("pagespeed-key");
			expect(await repo.findSystemEmailPassword()).toBe("email-password");
		});

		it("finds null when nothing is stored", async () => {
			await repo.create({});

			expect(await repo.findPagespeedApiKey()).toBeNull();
			expect(await repo.findSystemEmailPassword()).toBeNull();
		});

		it("finds null when there is no settings document", async () => {
			expect(await repo.findPagespeedApiKey()).toBeNull();
			expect(await repo.findSystemEmailPassword()).toBeNull();
		});

		it("removes a secret sent as null and stores its cleared flag", async () => {
			await repo.create({});
			await repo.update({ ...SECRETS, ...FLAGS });

			const updated = await repo.update({ pagespeedApiKey: null, pagespeedKeySet: false });

			const doc = await AppSettingsModel.collection.findOne({ singleton: true });
			expect(doc).not.toHaveProperty("pagespeedApiKey");
			expect(updated.pagespeedKeySet).toBe(false);
			expect(await repo.findPagespeedApiKey()).toBeNull();
			expect(updated.emailPasswordSet).toBe(true);
			expect(await repo.findSystemEmailPassword()).toBe("email-password");
		});

		it("keeps both secrets through an update that names neither", async () => {
			await repo.create({});
			await repo.update({ ...SECRETS, ...FLAGS });

			const updated = await repo.update({ checkTTL: 60 });

			expect(updated.pagespeedKeySet).toBe(true);
			expect(updated.emailPasswordSet).toBe(true);
			expect(await repo.findPagespeedApiKey()).toBe("pagespeed-key");
			expect(await repo.findSystemEmailPassword()).toBe("email-password");
		});

		it("reads both flags as false on a document written before they existed", async () => {
			await AppSettingsModel.collection.insertOne({ singleton: true, version: 2, checkTTL: 30, language: "gb", ...SECRETS });

			const settings = await repo.findSingleton();

			expect(settings?.pagespeedKeySet).toBe(false);
			expect(settings?.emailPasswordSet).toBe(false);
			expect(settings).not.toHaveProperty("pagespeedApiKey");
		});
	});
});
