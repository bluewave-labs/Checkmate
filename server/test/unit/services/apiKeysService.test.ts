import { afterEach, describe, expect, it, jest } from "@jest/globals";
import nodeCrypto from "node:crypto";
import { ApiKeysService } from "../../../src/domain/api-keys/api-key.service.ts";
import type { ApiKey, NewApiKey } from "../../../src/domain/api-keys/api-key.type.ts";
import { EncryptionService } from "../../../src/service/encryption/encryptionService.ts";
import { createMockLogger } from "../../helpers/createMockLogger.ts";

const makeApiKey = (overrides?: Partial<ApiKey>): ApiKey => ({
	id: "key-1",
	teamId: "team-1",
	createdBy: "user-1",
	name: "Home Assistant",
	keyId: "abcdefghijkl",
	role: "user",
	scopes: ["*:read"],
	createdAt: "2026-01-01T00:00:00.000Z",
	updatedAt: "2026-01-01T00:00:00.000Z",
	...overrides,
});

const setup = () => {
	const apiKeysRepository = {
		create: jest.fn(async (apiKey: NewApiKey) => makeApiKey({ name: apiKey.name, keyId: apiKey.keyId, role: apiKey.role, scopes: apiKey.scopes })),
		findByTeamId: jest.fn<() => Promise<ApiKey[]>>(),
		delete: jest.fn<() => Promise<ApiKey>>(),
		findByCredentials: jest.fn<(keyId: string, secretHash: string) => Promise<ApiKey | null>>(),
		updateLastUsedAt: jest.fn<(apiKeyId: string, lastUsedAt: Date) => Promise<void>>(),
	};
	const encryptionService = new EncryptionService([], createMockLogger(), nodeCrypto);
	const service = new ApiKeysService(apiKeysRepository, encryptionService);
	return { service, apiKeysRepository, encryptionService };
};

const createArgs = { teamId: "team-1", userId: "user-1", name: "Home Assistant", scopes: ["*:read"] };

describe("ApiKeysService", () => {
	describe("createApiKey", () => {
		it.each([
			[["*:read"], "user"],
			[["monitors:read", "incidents:read"], "user"],
			[["*:read", "*:write"], "admin"],
			[["incidents:write"], "admin"],
		])("works the role out from the scopes %j when none is given: %s", async (scopes, role) => {
			const { service, apiKeysRepository } = setup();

			const { apiKey } = await service.createApiKey({ ...createArgs, scopes });

			expect(apiKeysRepository.create).toHaveBeenCalledWith(expect.objectContaining({ role }));
			expect(apiKey.role).toBe(role);
		});

		it.each([
			["admin", ["*:read"]],
			["user", ["*:read", "*:write"]],
		] as const)("stores an explicit role %s whatever the scopes", async (role, scopes) => {
			const { service, apiKeysRepository } = setup();

			await service.createApiKey({ ...createArgs, role, scopes: [...scopes] });

			expect(apiKeysRepository.create).toHaveBeenCalledWith(expect.objectContaining({ role, scopes: [...scopes] }));
		});

		it("returns the key once, in the form ckm_<keyId>_<secret>", async () => {
			const { service } = setup();

			const { key, apiKey } = await service.createApiKey(createArgs);

			expect(key).toMatch(/^ckm_[A-Za-z0-9_-]{12}_[A-Za-z0-9_-]{43}$/);
			expect(key.slice(4, 16)).toBe(apiKey.keyId);
			expect(key[16]).toBe("_");
		});

		it("stores a hash of the secret and never the secret", async () => {
			const { service, apiKeysRepository, encryptionService } = setup();

			const { key } = await service.createApiKey(createArgs);

			const secret = key.slice(17);
			const [stored] = apiKeysRepository.create.mock.calls[0];
			expect(stored.secretHash).toBe(encryptionService.hash(secret));
			expect(JSON.stringify(stored)).not.toContain(secret);
		});

		it("stores the team, creator, name, scopes and expiry it was given", async () => {
			const { service, apiKeysRepository } = setup();

			await service.createApiKey({ ...createArgs, scopes: ["*:read", "*:write"], expiresAt: "2027-01-01T00:00:00.000Z" });

			const [stored] = apiKeysRepository.create.mock.calls[0];
			expect(stored).toMatchObject({
				teamId: "team-1",
				createdBy: "user-1",
				name: "Home Assistant",
				scopes: ["*:read", "*:write"],
				expiresAt: "2027-01-01T00:00:00.000Z",
			});
		});

		it("does not put the secret or its hash on the returned key record", async () => {
			const { service } = setup();

			const { key, apiKey } = await service.createApiKey(createArgs);

			expect(apiKey).not.toHaveProperty("secretHash");
			expect(JSON.stringify(apiKey)).not.toContain(key.slice(17));
		});

		it("generates a different key every time", async () => {
			const { service } = setup();

			const first = await service.createApiKey(createArgs);
			const second = await service.createApiKey(createArgs);

			expect(first.key).not.toBe(second.key);
			expect(first.apiKey.keyId).not.toBe(second.apiKey.keyId);
		});

		it("works without an encryption key configured", async () => {
			const { service, encryptionService } = setup();

			expect(encryptionService.isConfigured()).toBe(false);
			await expect(service.createApiKey(createArgs)).resolves.toMatchObject({ key: expect.stringMatching(/^ckm_/) });
		});
	});

	describe("getApiKeysByTeamId", () => {
		it("returns the team's keys from the repository", async () => {
			const { service, apiKeysRepository } = setup();
			const keys = [makeApiKey(), makeApiKey({ id: "key-2" })];
			apiKeysRepository.findByTeamId.mockResolvedValue(keys);

			const result = await service.getApiKeysByTeamId("team-1");

			expect(apiKeysRepository.findByTeamId).toHaveBeenCalledWith("team-1");
			expect(result).toBe(keys);
		});
	});

	describe("deleteApiKey", () => {
		it("deletes the key within the caller's team", async () => {
			const { service, apiKeysRepository } = setup();
			apiKeysRepository.delete.mockResolvedValue(makeApiKey());

			const result = await service.deleteApiKey("key-1", "team-1");

			expect(apiKeysRepository.delete).toHaveBeenCalledWith("key-1", "team-1");
			expect(result.id).toBe("key-1");
		});
	});

	describe("authenticate", () => {
		const NOW = new Date("2026-06-01T12:00:00.000Z");
		const key = `ckm_abcdefghijkl_${"s".repeat(43)}`;

		const setupAt = (stored: ApiKey | null) => {
			jest.useFakeTimers({ now: NOW });
			const context = setup();
			context.apiKeysRepository.findByCredentials.mockResolvedValue(stored);
			return context;
		};

		afterEach(() => {
			jest.useRealTimers();
		});

		it("looks the key up by its id and the hash of its secret", async () => {
			const { service, apiKeysRepository, encryptionService } = setupAt(makeApiKey());

			const result = await service.authenticate(key);

			expect(apiKeysRepository.findByCredentials).toHaveBeenCalledWith("abcdefghijkl", encryptionService.hash("s".repeat(43)));
			expect(result?.id).toBe("key-1");
		});

		it("returns null without a lookup for a key it cannot parse", async () => {
			const { service, apiKeysRepository } = setupAt(makeApiKey());

			await expect(service.authenticate("ckm_short")).resolves.toBeNull();
			await expect(service.authenticate("not-a-key")).resolves.toBeNull();
			expect(apiKeysRepository.findByCredentials).not.toHaveBeenCalled();
		});

		it("returns null when no key matches", async () => {
			const { service, apiKeysRepository } = setupAt(null);

			await expect(service.authenticate(key)).resolves.toBeNull();
			expect(apiKeysRepository.updateLastUsedAt).not.toHaveBeenCalled();
		});

		it.each([
			["a second ago", "2026-06-01T11:59:59.000Z"],
			["exactly now", "2026-06-01T12:00:00.000Z"],
		])("returns null for a key that expired %s, and does not record a use", async (_label, expiresAt) => {
			const { service, apiKeysRepository } = setupAt(makeApiKey({ expiresAt }));

			await expect(service.authenticate(key)).resolves.toBeNull();
			expect(apiKeysRepository.updateLastUsedAt).not.toHaveBeenCalled();
		});

		it("accepts a key that expires in the future", async () => {
			const { service } = setupAt(makeApiKey({ expiresAt: "2026-06-01T12:00:01.000Z" }));

			await expect(service.authenticate(key)).resolves.toMatchObject({ id: "key-1" });
		});

		it("records the first use", async () => {
			const { service, apiKeysRepository } = setupAt(makeApiKey());

			await service.authenticate(key);

			expect(apiKeysRepository.updateLastUsedAt).toHaveBeenCalledWith("key-1", NOW);
		});

		it("does not record another use within an hour of the last", async () => {
			const { service, apiKeysRepository } = setupAt(makeApiKey({ lastUsedAt: "2026-06-01T11:00:01.000Z" }));

			await service.authenticate(key);

			expect(apiKeysRepository.updateLastUsedAt).not.toHaveBeenCalled();
		});

		it("records a use an hour or more after the last", async () => {
			const { service, apiKeysRepository } = setupAt(makeApiKey({ lastUsedAt: "2026-06-01T11:00:00.000Z" }));

			await service.authenticate(key);

			expect(apiKeysRepository.updateLastUsedAt).toHaveBeenCalledWith("key-1", NOW);
		});
	});
});
