import { describe, expect, it, beforeAll, afterAll, beforeEach } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { MonitorModel } from "../../src/domain/monitors/monitor.model.ts";
import { migrateGrpcMonitorTlsUrls } from "../../src/db/migration/0021_migrateGrpcMonitorTlsUrls.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";

const logger = createMockLogger();
const UPDATED_AT = new Date("2026-01-01T00:00:00.000Z");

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

const insertMonitor = (name: string, type: string, url: string, ignoreTlsErrors?: boolean) =>
	MonitorModel.collection.insertOne({ name, type, url, ignoreTlsErrors, updatedAt: UPDATED_AT });

const find = (name: string) => MonitorModel.collection.findOne({ name });

describe("0021_migrateGrpcMonitorTlsUrls", () => {
	it.each([
		["grpc.example.com", "https://grpc.example.com"],
		["http://grpc.example.com", "https://grpc.example.com"],
		["https://grpc.example.com", "https://grpc.example.com"],
	])("keeps TLS for a monitor that ignored TLS errors: %s", async (url, expected) => {
		await insertMonitor("legacy", "grpc", url, true);

		await migrateGrpcMonitorTlsUrls(logger);

		expect((await find("legacy"))?.url).toBe(expected);
	});

	it.each([
		["grpc.example.com", "grpc.example.com"],
		["http://grpc.example.com", "http://grpc.example.com"],
		["https://grpc.example.com", "grpc.example.com"],
	])("keeps plaintext for a monitor that did not ignore TLS errors: %s", async (url, expected) => {
		await insertMonitor("legacy", "grpc", url, false);

		await migrateGrpcMonitorTlsUrls(logger);

		expect((await find("legacy"))?.url).toBe(expected);
	});

	it("treats a missing ignoreTlsErrors as off", async () => {
		await insertMonitor("legacy", "grpc", "https://grpc.example.com");

		await migrateGrpcMonitorTlsUrls(logger);

		expect((await find("legacy"))?.url).toBe("grpc.example.com");
	});

	it("leaves other monitor types alone", async () => {
		await insertMonitor("http", "http", "https://example.com", false);
		await insertMonitor("port", "port", "example.com", true);

		await migrateGrpcMonitorTlsUrls(logger);

		expect((await find("http"))?.url).toBe("https://example.com");
		expect((await find("port"))?.url).toBe("example.com");
	});

	it("does not touch updatedAt", async () => {
		await insertMonitor("legacy", "grpc", "grpc.example.com", true);

		await migrateGrpcMonitorTlsUrls(logger);

		expect((await find("legacy"))?.updatedAt).toEqual(UPDATED_AT);
	});

	it("changes nothing on a second run", async () => {
		await insertMonitor("tls", "grpc", "grpc.example.com", true);
		await insertMonitor("plain", "grpc", "https://grpc.example.com", false);

		await migrateGrpcMonitorTlsUrls(logger);
		await migrateGrpcMonitorTlsUrls(logger);

		expect((await find("tls"))?.url).toBe("https://grpc.example.com");
		expect((await find("plain"))?.url).toBe("grpc.example.com");
	});
});
