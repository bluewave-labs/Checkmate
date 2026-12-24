import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import nodeCrypto from "node:crypto";
import { readFileSync } from "node:fs";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { importMonitorsBodyValidation } from "../../src/api/validation/monitorValidation.ts";
import { MonitorModel } from "../../src/domain/monitors/monitor.model.ts";
import { GroupModel } from "../../src/domain/groups/group.model.ts";
import MongoGroupsRepository from "../../src/domain/groups/group.repository.mongo.ts";
import MongoMonitorsRepository from "../../src/domain/monitors/monitor.repository.mongo.ts";
import { MonitorService } from "../../src/domain/monitors/monitor.service.ts";
import { EncryptionService } from "../../src/service/encryption/encryptionService.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";

const fixture = (name: string) => readFileSync(new URL(`../fixtures/docker-tls/${name}`, import.meta.url), "utf8");
const CA = fixture("ca.pem");
const CLIENT_CERT = fixture("client-cert.pem");
const CLIENT_KEY = fixture("client-key.pem");

let mongod: MongoMemoryServer;

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
	await MonitorModel.init();
}, 120_000);

afterAll(async () => {
	await mongoose.disconnect();
	await mongod.stop();
});

beforeEach(async () => {
	await MonitorModel.deleteMany({});
});

const setup = () => {
	const monitorsRepository = new MongoMonitorsRepository();
	const encryptionService = new EncryptionService([nodeCrypto.randomBytes(32)], createMockLogger(), nodeCrypto);
	const scheduler = { addJob: jest.fn(), updateJob: jest.fn(), deleteJob: jest.fn() };
	const service = new MonitorService({
		scheduler,
		logger: createMockLogger(),
		games: {},
		monitorsRepository,
		encryptionService,
		groupsRepository: new MongoGroupsRepository(),
	} as unknown as ConstructorParameters<typeof MonitorService>[0]);
	return { service, monitorsRepository, encryptionService };
};

const newIds = () => ({ teamId: new mongoose.Types.ObjectId().toString(), userId: new mongoose.Types.ObjectId().toString() });

const createBody = (overrides: Record<string, unknown>) => ({ name: "monitor", notifications: [], tags: [], ...overrides }) as never;

describe("monitor export and import", () => {
	it("exports a TLS Docker monitor with its key in the clear and imports it as a working monitor", async () => {
		const { service, monitorsRepository, encryptionService } = setup();
		const source = newIds();
		const target = newIds();
		await service.createMonitor(
			source.teamId,
			source.userId,
			createBody({ type: "docker", url: "tcp://host:2376", dockerTlsCa: CA, dockerTlsCert: CLIENT_CERT, dockerTlsKey: CLIENT_KEY })
		);

		const exported = JSON.parse(JSON.stringify(await service.exportMonitorsToJSON({ teamId: source.teamId })));
		expect(exported[0].dockerTlsKey).toBe(CLIENT_KEY);

		const { monitors } = importMonitorsBodyValidation.parse({ monitors: exported });
		const result = await service.importMonitorsFromJSON({ teamId: target.teamId, userId: target.userId, monitors });
		expect(result.imported).toBe(1);

		const [imported] = await monitorsRepository.findByTeamId(target.teamId, {});
		expect(imported).toMatchObject({ type: "docker", url: "tcp://host:2376", dockerTlsCa: CA, dockerTlsCert: CLIENT_CERT, dockerTlsKeySet: true });
		expect(imported).not.toHaveProperty("dockerTlsKey");

		const stored = await monitorsRepository.findDockerTlsKeyById(imported.id);
		expect(stored).not.toBe(CLIENT_KEY);
		expect(encryptionService.decrypt(stored as string)).toBe(CLIENT_KEY);
	});

	it("exports a hardware monitor with its secret and imports it with the secret stored", async () => {
		const { service, monitorsRepository } = setup();
		const source = newIds();
		const target = newIds();
		await service.createMonitor(
			source.teamId,
			source.userId,
			createBody({ type: "hardware", url: "http://capture:59232/api/v1/metrics", secret: "capture-secret" })
		);

		const exported = JSON.parse(JSON.stringify(await service.exportMonitorsToJSON({ teamId: source.teamId })));
		expect(exported[0].secret).toBe("capture-secret");

		const { monitors } = importMonitorsBodyValidation.parse({ monitors: exported });
		await service.importMonitorsFromJSON({ teamId: target.teamId, userId: target.userId, monitors });

		const [imported] = await monitorsRepository.findByTeamId(target.teamId, {});
		expect(imported.secretSet).toBe(true);
		expect(imported).not.toHaveProperty("secret");
		await expect(monitorsRepository.findSecretById(imported.id)).resolves.toBe("capture-secret");
	});

	it("leaves a monitor without credentials without any after a round trip", async () => {
		const { service, monitorsRepository } = setup();
		const source = newIds();
		const target = newIds();
		await service.createMonitor(source.teamId, source.userId, createBody({ type: "http", url: "https://example.com" }));

		const exported = JSON.parse(JSON.stringify(await service.exportMonitorsToJSON({ teamId: source.teamId })));
		expect(exported[0]).not.toHaveProperty("secret");
		expect(exported[0]).not.toHaveProperty("dockerTlsKey");

		const { monitors } = importMonitorsBodyValidation.parse({ monitors: exported });
		await service.importMonitorsFromJSON({ teamId: target.teamId, userId: target.userId, monitors });

		const [imported] = await monitorsRepository.findByTeamId(target.teamId, {});
		expect(imported).toMatchObject({ type: "http", url: "https://example.com", secretSet: false, dockerTlsKeySet: false });
	});

	it("imports a monitor into no group, whatever group it was exported from", async () => {
		const { service, monitorsRepository } = setup();
		const source = newIds();
		const target = newIds();
		const group = await GroupModel.create({ teamId: source.teamId, name: "Websites" });
		const groupId = group._id.toString();
		await service.createMonitor(source.teamId, source.userId, createBody({ type: "http", url: "https://example.com", groupId }));

		const exported = JSON.parse(JSON.stringify(await service.exportMonitorsToJSON({ teamId: source.teamId })));
		expect(exported[0].groupId).toBe(groupId);

		const { monitors } = importMonitorsBodyValidation.parse({ monitors: exported });
		expect(monitors[0]).not.toHaveProperty("groupId");
		await service.importMonitorsFromJSON({ teamId: target.teamId, userId: target.userId, monitors });

		const [imported] = await monitorsRepository.findByTeamId(target.teamId, {});
		expect(imported.groupId).toBeNull();
	});

	it("does not create a monitor in another team's group", async () => {
		const { service, monitorsRepository } = setup();
		const source = newIds();
		const target = newIds();
		const group = await GroupModel.create({ teamId: source.teamId, name: "Websites" });
		const body = createBody({ type: "http", url: "https://example.com", groupId: group._id.toString() });

		await expect(service.createMonitor(target.teamId, target.userId, body)).rejects.toMatchObject({ status: 404 });
		await expect(monitorsRepository.findByTeamId(target.teamId, {})).resolves.toEqual([]);
	});
});
