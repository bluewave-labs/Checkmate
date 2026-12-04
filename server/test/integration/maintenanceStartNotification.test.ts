import { afterAll, beforeAll, expect, it, jest } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { MaintenanceStartNotificationService } from "../../src/domain/maintenance-windows/maintenance-start-notification.service.ts";
import { MaintenanceWindowModel } from "../../src/domain/maintenance-windows/maintenance-window.model.ts";
import MongoMaintenanceWindowsRepository from "../../src/domain/maintenance-windows/maintenance-window.repository.mongo.ts";
import type { IMonitorsRepository } from "../../src/domain/monitors/monitor.repository.interface.ts";
import type { INotificationsRepository } from "../../src/domain/notifications/notification.repository.interface.ts";
import type { INotificationsService } from "../../src/domain/notifications/notification.service.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";

let mongod: MongoMemoryServer | undefined;

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
	await MaintenanceWindowModel.init();
}, 120_000);

afterAll(async () => {
	await mongoose.disconnect();
	await mongod?.stop();
});

it("claims each opted-in occurrence once across concurrent workers, independently of monitor checks", async () => {
	const windows = new MongoMaintenanceWindowsRepository();
	const teamId = new mongoose.Types.ObjectId().toString();
	const monitorId = new mongoose.Types.ObjectId().toString();
	const channelId = new mongoose.Types.ObjectId().toString();
	const start = Date.now() + 60_000;
	const repeat = 86_400_000;
	const window = {
		teamId,
		monitorIds: [monitorId],
		active: true,
		name: "Scheduled maintenance",
		duration: 5,
		durationUnit: "minutes" as const,
		start: new Date(start).toISOString(),
		end: new Date(start + 300_000).toISOString(),
		repeat,
	};
	await windows.create(window);
	await windows.create({ ...window, startNotificationId: channelId });
	const monitors = {
		findByIds: async () => [{ id: monitorId, teamId, name: "Example" }],
	} as unknown as IMonitorsRepository;
	const channels = {
		findNotificationsByIds: async () => [{ id: channelId, teamId, type: "webhook" }],
	} as unknown as INotificationsRepository;
	const sendMaintenanceStart = jest.fn<INotificationsService["sendMaintenanceStart"]>().mockResolvedValue(true);
	const notifications = { sendMaintenanceStart } as INotificationsService;
	const workerA = new MaintenanceStartNotificationService(windows, monitors, channels, notifications, createMockLogger());
	const workerB = new MaintenanceStartNotificationService(windows, monitors, channels, notifications, createMockLogger());

	await workerA.handleJob(new Date(start - 1));
	expect(sendMaintenanceStart).not.toHaveBeenCalled();

	await Promise.all([workerA.handleJob(new Date(start)), workerB.handleJob(new Date(start))]);
	await workerB.handleJob(new Date(start + 1000));
	expect(sendMaintenanceStart.mock.calls.map(([, , occurrence]) => occurrence)).toEqual([start]);

	await workerB.handleJob(new Date(start + repeat));
	expect(sendMaintenanceStart.mock.calls.map(([, , occurrence]) => occurrence)).toEqual([start, start + repeat]);
});
