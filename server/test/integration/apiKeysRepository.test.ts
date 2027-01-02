import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import nodeCrypto from "node:crypto";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { apiKeyErrors } from "../../src/domain/api-keys/api-key.errors.ts";
import { ApiKeyModel } from "../../src/domain/api-keys/api-key.model.ts";
import MongoApiKeysRepository from "../../src/domain/api-keys/api-key.repository.mongo.ts";
import { apiKeySchema } from "../../src/domain/api-keys/api-key.schema.ts";
import type { NewApiKey } from "../../src/domain/api-keys/api-key.type.ts";

let mongod: MongoMemoryServer;

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
	await ApiKeyModel.init();
}, 120_000);

afterAll(async () => {
	await mongoose.disconnect();
	await mongod.stop();
});

beforeEach(async () => {
	await ApiKeyModel.deleteMany({});
});

const newId = () => new mongoose.Types.ObjectId().toString();

const makeNewApiKey = (overrides?: Partial<NewApiKey>): NewApiKey => ({
	teamId: newId(),
	createdBy: newId(),
	name: "Home Assistant",
	keyId: nodeCrypto.randomBytes(9).toString("base64url"),
	secretHash: "a".repeat(64),
	role: "user",
	scopes: ["*:read"],
	...overrides,
});

describe("MongoApiKeysRepository", () => {
	describe("create", () => {
		it("returns the stored key as an entity", async () => {
			const repo = new MongoApiKeysRepository();
			const input = makeNewApiKey({ scopes: ["*:read", "*:write"] });

			const created = await repo.create(input);

			expect(created).toMatchObject({ teamId: input.teamId, createdBy: input.createdBy, name: "Home Assistant", keyId: input.keyId });
			expect(created.scopes).toEqual(["*:read", "*:write"]);
			expect(created.expiresAt).toBeUndefined();
			expect(created.lastUsedAt).toBeUndefined();
			expect(apiKeySchema.safeParse(created).success).toBe(true);
		});

		it("stores the hash and does not return it", async () => {
			const repo = new MongoApiKeysRepository();

			const created = await repo.create(makeNewApiKey({ secretHash: "b".repeat(64) }));

			expect(created).not.toHaveProperty("secretHash");
			const stored = await ApiKeyModel.findById(created.id).select("+secretHash").lean();
			expect(stored?.secretHash).toBe("b".repeat(64));
		});

		it("leaves the hash out of an ordinary model read", async () => {
			const repo = new MongoApiKeysRepository();
			const created = await repo.create(makeNewApiKey());

			const loaded = await ApiKeyModel.findById(created.id).lean();

			expect(loaded).not.toHaveProperty("secretHash");
		});

		it("stores an expiry and returns it as an ISO string", async () => {
			const repo = new MongoApiKeysRepository();

			const created = await repo.create(makeNewApiKey({ expiresAt: "2027-01-01T00:00:00.000Z" }));

			expect(created.expiresAt).toBe("2027-01-01T00:00:00.000Z");
		});

		it("rejects a second key with the same keyId", async () => {
			const repo = new MongoApiKeysRepository();
			await repo.create(makeNewApiKey({ keyId: "samekeyid123" }));

			await expect(repo.create(makeNewApiKey({ keyId: "samekeyid123" }))).rejects.toThrow();
		});
	});

	describe("findByTeamId", () => {
		it("returns the team's keys, newest first, and no other team's", async () => {
			const repo = new MongoApiKeysRepository();
			const teamId = newId();
			const older = await repo.create(makeNewApiKey({ teamId, name: "older" }));
			await ApiKeyModel.updateOne({ _id: older.id }, { $set: { createdAt: new Date("2026-01-01T00:00:00.000Z") } }, { timestamps: false });
			await repo.create(makeNewApiKey({ teamId, name: "newer" }));
			await repo.create(makeNewApiKey({ name: "other-team" }));

			const keys = await repo.findByTeamId(teamId);

			expect(keys.map((key) => key.name)).toEqual(["newer", "older"]);
			expect(keys.every((key) => !("secretHash" in key))).toBe(true);
		});

		it("returns an empty list for a team with no keys", async () => {
			const repo = new MongoApiKeysRepository();

			await expect(repo.findByTeamId(newId())).resolves.toEqual([]);
		});
	});

	describe("findByCredentials", () => {
		it("returns the key for its id and hash, without the hash", async () => {
			const repo = new MongoApiKeysRepository();
			const created = await repo.create(makeNewApiKey({ keyId: "credentials1", secretHash: "c".repeat(64) }));

			const found = await repo.findByCredentials("credentials1", "c".repeat(64));

			expect(found?.id).toBe(created.id);
			expect(found).not.toHaveProperty("secretHash");
		});

		it("returns null for the right id with the wrong hash", async () => {
			const repo = new MongoApiKeysRepository();
			await repo.create(makeNewApiKey({ keyId: "credentials2", secretHash: "c".repeat(64) }));

			await expect(repo.findByCredentials("credentials2", "d".repeat(64))).resolves.toBeNull();
		});

		it("returns null for the right hash with another key's id", async () => {
			const repo = new MongoApiKeysRepository();
			await repo.create(makeNewApiKey({ keyId: "credentials3", secretHash: "c".repeat(64) }));
			await repo.create(makeNewApiKey({ keyId: "credentials4", secretHash: "e".repeat(64) }));

			await expect(repo.findByCredentials("credentials4", "c".repeat(64))).resolves.toBeNull();
		});
	});

	describe("updateLastUsedAt", () => {
		it("sets the last use and leaves updatedAt alone", async () => {
			const repo = new MongoApiKeysRepository();
			const created = await repo.create(makeNewApiKey());
			const usedAt = new Date("2030-01-01T00:00:00.000Z");

			await repo.updateLastUsedAt(created.id, usedAt);

			const [stored] = await repo.findByTeamId(created.teamId);
			expect(stored.lastUsedAt).toBe(usedAt.toISOString());
			expect(stored.updatedAt).toBe(created.updatedAt);
		});
	});

	describe("delete", () => {
		it("deletes the key and returns it", async () => {
			const repo = new MongoApiKeysRepository();
			const created = await repo.create(makeNewApiKey());

			const deleted = await repo.delete(created.id, created.teamId);

			expect(deleted.id).toBe(created.id);
			expect(deleted).not.toHaveProperty("secretHash");
			expect(await ApiKeyModel.countDocuments({})).toBe(0);
		});

		it("does not delete another team's key", async () => {
			const repo = new MongoApiKeysRepository();
			const created = await repo.create(makeNewApiKey());

			await expect(repo.delete(created.id, newId())).rejects.toMatchObject({ definition: apiKeyErrors.notFound });
			expect(await ApiKeyModel.countDocuments({})).toBe(1);
		});

		it("throws not found for an unknown id", async () => {
			const repo = new MongoApiKeysRepository();

			await expect(repo.delete(newId(), newId())).rejects.toMatchObject({ definition: apiKeyErrors.notFound });
		});
	});

	describe("role", () => {
		it.each([["user"], ["admin"]] as const)("stores and returns the role %s", async (role) => {
			const repo = new MongoApiKeysRepository();
			const created = await repo.create(makeNewApiKey({ role }));

			const [found] = await repo.findByTeamId(created.teamId);

			expect(created.role).toBe(role);
			expect(found?.role).toBe(role);
		});

		it("returns the role when a key is found by its credentials", async () => {
			const repo = new MongoApiKeysRepository();
			const created = await repo.create(makeNewApiKey({ role: "admin", keyId: "rolekeyid123", secretHash: "d".repeat(64) }));

			const found = await repo.findByCredentials(created.keyId, "d".repeat(64));

			expect(found?.role).toBe("admin");
		});

		it("refuses a key with no role, or with a role a key may not have", async () => {
			const repo = new MongoApiKeysRepository();
			const { role: _role, ...withoutRole } = makeNewApiKey();

			await expect(repo.create(withoutRole as NewApiKey)).rejects.toThrow();
			await expect(repo.create(makeNewApiKey({ role: "superadmin" as never }))).rejects.toThrow();
		});

		it("reads a stored key that has no role as a user", async () => {
			const repo = new MongoApiKeysRepository();
			const { role: _role, ...withoutRole } = makeNewApiKey({ keyId: "legacykeyid12", secretHash: "e".repeat(64) });
			await ApiKeyModel.collection.insertOne({
				...withoutRole,
				teamId: new mongoose.Types.ObjectId(withoutRole.teamId),
				createdBy: new mongoose.Types.ObjectId(withoutRole.createdBy),
				createdAt: new Date(),
				updatedAt: new Date(),
			});

			const found = await repo.findByCredentials("legacykeyid12", "e".repeat(64));

			expect(found?.role).toBe("user");
		});
	});
});
