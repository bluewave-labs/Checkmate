import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import Docker from "dockerode";
import got from "got";
import jmespath from "jmespath";
import nodeCrypto from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { backfillMonitorSecretSet } from "../../src/db/migration/0016_backfillMonitorSecretSet.ts";
import type { Job } from "../../src/domain/jobs/job.type.ts";
import { MonitorModel } from "../../src/domain/monitors/monitor.model.ts";
import MongoMonitorsRepository from "../../src/domain/monitors/monitor.repository.mongo.ts";
import { MonitorService } from "../../src/domain/monitors/monitor.service.ts";
import { EncryptionService } from "../../src/service/encryption/encryptionService.ts";
import { AdvancedMatcher } from "../../src/service/networkProviders/AdvancedMatcher.ts";
import { DockerProvider } from "../../src/service/networkProviders/DockerProvider.ts";
import { HardwareProvider } from "../../src/service/networkProviders/HardwareProvider.ts";
import { HttpProvider } from "../../src/service/networkProviders/HttpProvider.ts";
import { ProviderRegistry } from "../../src/service/networkProviders/providerRegistry.ts";
import type { MonitorStatusResponse } from "../../src/types/network.ts";
import { WorkerPipeline } from "../../src/worker/worker.pipeline.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";

type CaptureRequest = { path: string; authorization: string | undefined };

const SECRET = "capture-secret";
const HARDWARE_PATH = "/api/v1/metrics";
const DOCKER_PATH = "/api/v1/metrics/docker";

let mongod: MongoMemoryServer;
let capture: http.Server;
let captureUrl: string;
let acceptedSecret = SECRET;
let requests: CaptureRequest[] = [];

const captureBody = (path: string) => {
	if (path.startsWith(DOCKER_PATH)) return { data: [], errors: null };
	return { data: { cpu: {}, memory: {}, disk: [], host: {} }, errors: [] };
};

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
	await MonitorModel.init();

	capture = http.createServer((req, res) => {
		const path = req.url ?? "";
		requests.push({ path, authorization: req.headers.authorization });
		const authorized = req.headers.authorization === `Bearer ${acceptedSecret}`;
		res.writeHead(authorized ? 200 : 401, { "Content-Type": "application/json" });
		res.end(JSON.stringify(authorized ? captureBody(path) : { error: "Unauthorized" }));
	});
	await new Promise<void>((resolve) => capture.listen(0, "127.0.0.1", resolve));
	captureUrl = `http://127.0.0.1:${(capture.address() as AddressInfo).port}`;
}, 120_000);

afterAll(async () => {
	await new Promise((resolve) => capture.close(resolve));
	await mongoose.disconnect();
	await mongod.stop();
});

beforeEach(async () => {
	await MonitorModel.deleteMany({});
	acceptedSecret = SECRET;
	requests = [];
});

afterEach(() => {
	jest.restoreAllMocks();
});

const setup = () => {
	const logger = createMockLogger();
	const monitorsRepository = new MongoMonitorsRepository();
	const encryptionService = new EncryptionService([nodeCrypto.randomBytes(32)], logger, nodeCrypto);

	const monitorService = new MonitorService({
		scheduler: { addJob: jest.fn(), updateJob: jest.fn(), deleteJob: jest.fn() },
		logger,
		games: {},
		monitorsRepository,
		encryptionService,
	} as unknown as ConstructorParameters<typeof MonitorService>[0]);

	const httpProvider = new HttpProvider(got, new AdvancedMatcher(jmespath));
	const providerRegistry = new ProviderRegistry([
		httpProvider,
		new HardwareProvider(httpProvider),
		new DockerProvider(logger, Docker, encryptionService, httpProvider),
	]);
	const probe = jest.spyOn(providerRegistry, "probe");

	const results: MonitorStatusResponse[] = [];
	const pipeline = new WorkerPipeline({
		logger,
		monitorsRepository,
		providerRegistry,
		maintenanceWindowsRepository: { findByMonitorId: async () => [] },
		proxyResolver: { resolve: async () => undefined },
		checkService: {
			toCheck: (status: MonitorStatusResponse) => {
				results.push(status);
				return { id: "check" };
			},
		},
		bufferService: { addToBuffer: jest.fn(), addDockerLogToBuffer: jest.fn() },
		dockerLogsService: { buildDockerLogs: async () => [] },
		egressService: { assessAfterFailure: async () => null, shouldClearStatusWindow: () => false },
	} as unknown as ConstructorParameters<typeof WorkerPipeline>[0]);

	const teamId = new mongoose.Types.ObjectId().toString();
	const userId = new mongoose.Types.ObjectId().toString();
	const create = (body: Record<string, unknown>) =>
		monitorService.createMonitor(teamId, userId, { name: "monitor", notifications: [], tags: [], ...body } as never);
	const edit = (monitorId: string, body: Record<string, unknown>) => monitorService.editMonitor({ teamId, monitorId, body });
	const runCheck = async (monitorId: string) => {
		await pipeline.handleCheck({ refId: monitorId, nextScheduledAt: Date.now() } as Job);
		return results[results.length - 1];
	};

	return { create, edit, runCheck, probe, monitorsRepository };
};

const lastRequest = () => requests[requests.length - 1];

describe("a check against Capture", () => {
	it("sends the secret of a hardware monitor, which Capture accepts", async () => {
		const { create, runCheck } = setup();
		const monitor = await create({ type: "hardware", url: `${captureUrl}${HARDWARE_PATH}`, secret: SECRET });

		const result = await runCheck(monitor.id);

		expect(lastRequest()).toEqual({ path: HARDWARE_PATH, authorization: `Bearer ${SECRET}` });
		expect(result).toMatchObject({ type: "hardware", status: true, code: 200 });
	});

	it("sends the secret of a Docker monitor on a Capture url", async () => {
		const { create, runCheck } = setup();
		const monitor = await create({ type: "docker", url: `${captureUrl}${DOCKER_PATH}`, secret: SECRET });

		const result = await runCheck(monitor.id);

		expect(lastRequest().path.startsWith(DOCKER_PATH)).toBe(true);
		expect(lastRequest().authorization).toBe(`Bearer ${SECRET}`);
		expect(result).toMatchObject({ type: "docker", status: true });
	});

	it("never puts the secret on the monitor it hands to the provider", async () => {
		const { create, runCheck, probe } = setup();
		const monitor = await create({ type: "hardware", url: `${captureUrl}${HARDWARE_PATH}`, secret: SECRET });
		expect(monitor).not.toHaveProperty("secret");

		await runCheck(monitor.id);

		const [probed, context] = probe.mock.calls[0];
		expect(probed).not.toHaveProperty("secret");
		expect(probed.secretSet).toBe(true);
		expect(context?.secret).toBe(SECRET);
	});

	it("sends a secret changed by an edit on the next check", async () => {
		const { create, edit, runCheck } = setup();
		const monitor = await create({ type: "hardware", url: `${captureUrl}${HARDWARE_PATH}`, secret: SECRET });
		await edit(monitor.id, { secret: "rotated-secret" });
		acceptedSecret = "rotated-secret";

		const result = await runCheck(monitor.id);

		expect(lastRequest().authorization).toBe("Bearer rotated-secret");
		expect(result).toMatchObject({ status: true, code: 200 });
	});

	it("keeps sending the stored secret after an edit that does not mention it", async () => {
		const { create, edit, runCheck } = setup();
		const monitor = await create({ type: "hardware", url: `${captureUrl}${HARDWARE_PATH}`, secret: SECRET });
		await edit(monitor.id, { name: "renamed" });

		const result = await runCheck(monitor.id);

		expect(lastRequest().authorization).toBe(`Bearer ${SECRET}`);
		expect(result).toMatchObject({ status: true, code: 200 });
	});

	it("sends the secret of a monitor from before the flag existed, once the migration has run", async () => {
		const { runCheck } = setup();
		const inserted = await MonitorModel.collection.insertOne({
			teamId: new mongoose.Types.ObjectId(),
			userId: new mongoose.Types.ObjectId(),
			name: "legacy",
			type: "hardware",
			url: `${captureUrl}${HARDWARE_PATH}`,
			secret: SECRET,
		});
		await backfillMonitorSecretSet(createMockLogger());

		const result = await runCheck(inserted.insertedId.toString());

		expect(lastRequest().authorization).toBe(`Bearer ${SECRET}`);
		expect(result).toMatchObject({ status: true, code: 200 });
	});

	it("sends no secret for a monitor without one, and records the 401", async () => {
		const { runCheck } = setup();
		const inserted = await MonitorModel.collection.insertOne({
			teamId: new mongoose.Types.ObjectId(),
			userId: new mongoose.Types.ObjectId(),
			name: "no secret",
			type: "hardware",
			url: `${captureUrl}${HARDWARE_PATH}`,
		});

		const result = await runCheck(inserted.insertedId.toString());

		expect(lastRequest().authorization).toBeUndefined();
		expect(result).toMatchObject({ status: false, code: 401 });
	});

	it("records a 401 when Capture rejects the stored secret", async () => {
		const { create, runCheck } = setup();
		const monitor = await create({ type: "hardware", url: `${captureUrl}${HARDWARE_PATH}`, secret: SECRET });
		acceptedSecret = "a-different-secret";

		const result = await runCheck(monitor.id);

		expect(lastRequest().authorization).toBe(`Bearer ${SECRET}`);
		expect(result).toMatchObject({ status: false, code: 401 });
	});

	it("sends no Authorization header for an http monitor", async () => {
		const { create, runCheck } = setup();
		const monitor = await create({ type: "http", url: `${captureUrl}/health` });

		await runCheck(monitor.id);

		expect(lastRequest()).toEqual({ path: "/health", authorization: undefined });
	});
});
