import { describe, expect, it, beforeAll, afterAll, beforeEach } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { MonitorModel } from "../../src/domain/monitors/monitor.model.ts";
import { backfillMonitorSecretSet } from "../../src/db/migration/0016_backfillMonitorSecretSet.ts";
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
	await MonitorModel.collection.deleteMany({});
});

describe("0016_backfillMonitorSecretSet", () => {
	it("flags a monitor that has a secret", async () => {
		await MonitorModel.collection.insertOne({ name: "legacy", secret: "capture-secret" });

		await backfillMonitorSecretSet(logger);

		const doc = await MonitorModel.collection.findOne({ name: "legacy" });
		expect(doc?.secretSet).toBe(true);
		expect(doc?.secret).toBe("capture-secret");
	});

	it.each([
		["no secret", {}],
		["an empty secret", { secret: "" }],
		["a blank secret", { secret: "   " }],
		["a null secret", { secret: null }],
	])("does not flag a monitor with %s", async (_label, fields) => {
		await MonitorModel.collection.insertOne({ name: "legacy", ...fields });

		await backfillMonitorSecretSet(logger);

		const doc = await MonitorModel.collection.findOne({ name: "legacy" });
		expect(doc?.secretSet).toBeUndefined();
	});

	it("flags only the monitors that have a secret", async () => {
		await MonitorModel.collection.insertMany([
			{ name: "with", secret: "capture-secret" },
			{ name: "without" },
			{ name: "also-with", secret: "another" },
		]);

		await backfillMonitorSecretSet(logger);

		const flagged = await MonitorModel.collection.find({ secretSet: true }).toArray();
		expect(flagged.map((doc) => doc.name).sort()).toEqual(["also-with", "with"]);
	});

	it("can run twice", async () => {
		await MonitorModel.collection.insertOne({ name: "legacy", secret: "capture-secret" });

		await backfillMonitorSecretSet(logger);
		await backfillMonitorSecretSet(logger);

		const doc = await MonitorModel.collection.findOne({ name: "legacy" });
		expect(doc?.secretSet).toBe(true);
	});

	it("rethrows when the update fails", async () => {
		await mongoose.disconnect();

		await expect(backfillMonitorSecretSet(logger)).rejects.toThrow();

		await mongoose.connect(mongod.getUri());
	});
});
