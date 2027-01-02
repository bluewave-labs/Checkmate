import { describe, expect, it, beforeAll, afterAll, beforeEach } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { ApiKeyModel } from "../../src/domain/api-keys/api-key.model.ts";
import { toApiKeyRole } from "../../src/domain/api-keys/api-key.type.ts";
import { backfillApiKeyRole } from "../../src/db/migration/0020_backfillApiKeyRole.ts";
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
	await ApiKeyModel.collection.deleteMany({});
});

const insertKey = (name: string, scopes: string[], extra: Record<string, unknown> = {}) =>
	ApiKeyModel.collection.insertOne({
		teamId: new mongoose.Types.ObjectId(),
		createdBy: new mongoose.Types.ObjectId(),
		name,
		keyId: name,
		secretHash: "a".repeat(64),
		scopes,
		createdAt: CREATED_AT,
		updatedAt: CREATED_AT,
		...extra,
	});

const roleOf = async (name: string) => (await ApiKeyModel.collection.findOne({ name }))?.role;

const SCOPE_SETS: string[][] = [
	["*:read"],
	["monitors:read", "incidents:read"],
	["*:read", "*:write"],
	["*:write"],
	["incidents:write"],
	["monitors:read", "incidents:write"],
	["write:read"],
];

describe("0020_backfillApiKeyRole", () => {
	it.each([[["*:read"]], [["monitors:read", "incidents:read"]]])("makes a key with only read scopes %j a user key", async (scopes) => {
		await insertKey("legacy", scopes);

		await backfillApiKeyRole(logger);

		expect(await roleOf("legacy")).toBe("user");
	});

	it.each([[["*:read", "*:write"]], [["*:write"]], [["incidents:write"]], [["monitors:read", "incidents:write"]]])(
		"makes a key with a write scope %j an admin key",
		async (scopes) => {
			await insertKey("legacy", scopes);

			await backfillApiKeyRole(logger);

			expect(await roleOf("legacy")).toBe("admin");
		}
	);

	it.each(SCOPE_SETS)("gives the scopes %j the role toApiKeyRole gives them", async (...scopes) => {
		await insertKey("legacy", scopes);

		await backfillApiKeyRole(logger);

		expect(await roleOf("legacy")).toBe(toApiKeyRole(scopes));
	});

	it("leaves a key that already has a role alone", async () => {
		await insertKey("member-with-write", ["*:read", "*:write"], { role: "user" });
		await insertKey("admin-reader", ["*:read"], { role: "admin" });

		await backfillApiKeyRole(logger);

		expect(await roleOf("member-with-write")).toBe("user");
		expect(await roleOf("admin-reader")).toBe("admin");
	});

	it("changes nothing but the role", async () => {
		await insertKey("legacy", ["*:read", "*:write"], { lastUsedAt: CREATED_AT });

		await backfillApiKeyRole(logger);

		const doc = await ApiKeyModel.collection.findOne({ name: "legacy" });
		expect(doc).toMatchObject({ scopes: ["*:read", "*:write"], secretHash: "a".repeat(64), updatedAt: CREATED_AT, lastUsedAt: CREATED_AT });
	});

	it("handles a mix of keys in one run", async () => {
		await insertKey("reader", ["*:read"]);
		await insertKey("writer", ["*:read", "*:write"]);
		await insertKey("narrow", ["incidents:write"]);

		await backfillApiKeyRole(logger);

		expect([await roleOf("reader"), await roleOf("writer"), await roleOf("narrow")]).toEqual(["user", "admin", "admin"]);
	});

	it("can run twice", async () => {
		await insertKey("reader", ["*:read"]);
		await insertKey("writer", ["*:read", "*:write"]);

		await backfillApiKeyRole(logger);
		const before = await ApiKeyModel.collection.find({}).sort({ name: 1 }).toArray();
		await backfillApiKeyRole(logger);
		const after = await ApiKeyModel.collection.find({}).sort({ name: 1 }).toArray();

		expect(after).toEqual(before);
	});

	it("does nothing when there are no keys", async () => {
		await expect(backfillApiKeyRole(logger)).resolves.toBeUndefined();
	});
});
