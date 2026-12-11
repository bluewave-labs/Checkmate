import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { ProxyModel } from "../../src/domain/proxies/proxy.model.ts";
import MongoProxiesRepository from "../../src/domain/proxies/proxy.repository.mongo.ts";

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
	await ProxyModel.deleteMany({});
});

const newId = () => new mongoose.Types.ObjectId().toString();
const PASSWORD = "proxy-password";

const setup = () => ({ repository: new MongoProxiesRepository(), teamId: newId() });

const proxyFields = (teamId: string) => ({
	teamId,
	name: "Egress proxy",
	protocol: "http" as const,
	host: "proxy.internal",
	port: 3128,
	username: "user",
});

describe("MongoProxiesRepository password", () => {
	it("returns a created proxy without its password and with its flag", async () => {
		const { repository, teamId } = setup();

		const created = await repository.create({ ...proxyFields(teamId), password: PASSWORD, passwordSet: true });

		expect(created).not.toHaveProperty("password");
		expect(created.passwordSet).toBe(true);
		expect(created.username).toBe("user");
	});

	it("stores the password it does not return", async () => {
		const { repository, teamId } = setup();

		const created = await repository.create({ ...proxyFields(teamId), password: PASSWORD, passwordSet: true });

		const doc = await ProxyModel.collection.findOne({ _id: new mongoose.Types.ObjectId(created.id) });
		expect(doc?.password).toBe(PASSWORD);
	});

	it("does not load the password in an ordinary model query", async () => {
		const { repository, teamId } = setup();
		const created = await repository.create({ ...proxyFields(teamId), password: PASSWORD, passwordSet: true });

		const doc = await ProxyModel.findById(created.id);

		expect(doc?.password).toBeUndefined();
		expect(doc?.passwordSet).toBe(true);
	});

	it("reads a proxy without its password by id, by team, in the full list and by id or null", async () => {
		const { repository, teamId } = setup();
		const created = await repository.create({ ...proxyFields(teamId), password: PASSWORD, passwordSet: true });

		const byId = await repository.findById(created.id, teamId);
		const byIdOrNull = await repository.findByIdOrNull(created.id);
		const byIdOrNullScoped = await repository.findByIdOrNull(created.id, teamId);
		const [byTeam] = await repository.findByTeamId(teamId);
		const [fromAll] = await repository.findAll();

		for (const proxy of [byId, byIdOrNull, byIdOrNullScoped, byTeam, fromAll]) {
			expect(proxy).not.toHaveProperty("password");
			expect(proxy?.passwordSet).toBe(true);
		}
	});

	it("defaults passwordSet to false for a proxy created without one", async () => {
		const { repository, teamId } = setup();

		const created = await repository.create(proxyFields(teamId));

		expect(created.passwordSet).toBe(false);
	});

	it("reads passwordSet as false on a document written before the flag existed", async () => {
		const { repository, teamId } = setup();
		const _id = new mongoose.Types.ObjectId();
		await ProxyModel.collection.insertOne({
			_id,
			...proxyFields(teamId),
			teamId: new mongoose.Types.ObjectId(teamId),
			password: PASSWORD,
			createdAt: new Date(),
			updatedAt: new Date(),
		});

		const found = await repository.findById(_id.toString(), teamId);

		expect(found.passwordSet).toBe(false);
		expect(found).not.toHaveProperty("password");
	});
});

describe("MongoProxiesRepository findPasswordById", () => {
	it("returns the stored password", async () => {
		const { repository, teamId } = setup();
		const created = await repository.create({ ...proxyFields(teamId), password: PASSWORD, passwordSet: true });

		expect(await repository.findPasswordById(created.id)).toBe(PASSWORD);
	});

	it("returns null for a proxy without a password", async () => {
		const { repository, teamId } = setup();
		const created = await repository.create(proxyFields(teamId));

		expect(await repository.findPasswordById(created.id)).toBeNull();
	});

	it("returns null for an id that does not exist", async () => {
		const { repository } = setup();

		expect(await repository.findPasswordById(newId())).toBeNull();
	});

	it("returns only the asked proxy's password", async () => {
		const { repository, teamId } = setup();
		const first = await repository.create({ ...proxyFields(teamId), password: PASSWORD, passwordSet: true });
		const second = await repository.create({ ...proxyFields(teamId), name: "Second proxy", password: "other-password", passwordSet: true });

		expect(await repository.findPasswordById(first.id)).toBe(PASSWORD);
		expect(await repository.findPasswordById(second.id)).toBe("other-password");
	});
});

describe("MongoProxiesRepository updateById password", () => {
	it("keeps the password and flag when the patch names neither", async () => {
		const { repository, teamId } = setup();
		const created = await repository.create({ ...proxyFields(teamId), password: PASSWORD, passwordSet: true });

		const updated = await repository.updateById(created.id, teamId, { name: "Renamed" });

		expect(updated.name).toBe("Renamed");
		expect(updated.passwordSet).toBe(true);
		expect(updated).not.toHaveProperty("password");
		expect(await repository.findPasswordById(created.id)).toBe(PASSWORD);
	});

	it("replaces the password without returning it", async () => {
		const { repository, teamId } = setup();
		const created = await repository.create({ ...proxyFields(teamId), password: PASSWORD, passwordSet: true });

		const updated = await repository.updateById(created.id, teamId, { password: "next-password", passwordSet: true });

		expect(updated).not.toHaveProperty("password");
		expect(await repository.findPasswordById(created.id)).toBe("next-password");
	});

	it("sets the flag when a password is added to a proxy that had none", async () => {
		const { repository, teamId } = setup();
		const created = await repository.create(proxyFields(teamId));

		const updated = await repository.updateById(created.id, teamId, { password: PASSWORD, passwordSet: true });

		expect(updated.passwordSet).toBe(true);
		expect(await repository.findPasswordById(created.id)).toBe(PASSWORD);
	});

	it("removes the password with unsetPassword and stores the cleared flag", async () => {
		const { repository, teamId } = setup();
		const created = await repository.create({ ...proxyFields(teamId), password: PASSWORD, passwordSet: true });

		const updated = await repository.updateById(created.id, teamId, { passwordSet: false }, { unsetPassword: true });

		expect(updated.passwordSet).toBe(false);
		expect(await repository.findPasswordById(created.id)).toBeNull();
		const doc = await ProxyModel.collection.findOne({ _id: new mongoose.Types.ObjectId(created.id) });
		expect(doc).not.toHaveProperty("password");
	});

	it("returns a deleted proxy without its password", async () => {
		const { repository, teamId } = setup();
		const created = await repository.create({ ...proxyFields(teamId), password: PASSWORD, passwordSet: true });

		const deleted = await repository.deleteById(created.id, teamId);

		expect(deleted).not.toHaveProperty("password");
		expect(await repository.findPasswordById(created.id)).toBeNull();
	});
});
