import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { NotificationModel } from "../../src/domain/notifications/notification.model.ts";
import MongoNotificationsRepository from "../../src/domain/notifications/notification.repository.mongo.ts";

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
	await NotificationModel.deleteMany({});
});

const newId = () => new mongoose.Types.ObjectId().toString();
const WEBHOOK_URL = "https://hooks.example.com/services/T000/B000";

const setup = () => ({ repository: new MongoNotificationsRepository(), teamId: newId(), userId: newId() });

describe("MongoNotificationsRepository webhookUrl", () => {
	it("stores a webhook channel's URL in webhookUrl and never returns it on the channel", async () => {
		const { repository, teamId, userId } = setup();

		const created = await repository.create({
			teamId,
			userId,
			type: "slack",
			notificationName: "#alerts",
			webhookUrl: WEBHOOK_URL,
			webhookUrlSet: true,
		});
		const found = await repository.findById(created.id, teamId);

		expect(found).not.toHaveProperty("webhookUrl");
		expect(found.webhookUrlSet).toBe(true);
		expect(found.address).toBeUndefined();
		expect(await repository.findCredentialsById(created.id, teamId)).toMatchObject({ webhookUrl: WEBHOOK_URL });
	});

	it("lists a team's webhook channel with its flag and without its webhookUrl", async () => {
		const { repository, teamId, userId } = setup();
		await repository.create({ teamId, userId, type: "discord", notificationName: "#status", webhookUrl: WEBHOOK_URL, webhookUrlSet: true });

		const [channel] = await repository.findByTeamId(teamId);

		expect(channel).not.toHaveProperty("webhookUrl");
		expect(channel?.webhookUrlSet).toBe(true);
	});

	it("replaces the URL on update without returning it", async () => {
		const { repository, teamId, userId } = setup();
		const created = await repository.create({
			teamId,
			userId,
			type: "slack",
			notificationName: "#alerts",
			webhookUrl: WEBHOOK_URL,
			webhookUrlSet: true,
		});

		const updated = await repository.updateById(created.id, teamId, { webhookUrl: "https://hooks.example.com/services/new" });

		expect(updated).not.toHaveProperty("webhookUrl");
		expect(await repository.findCredentialsById(created.id, teamId)).toMatchObject({ webhookUrl: "https://hooks.example.com/services/new" });
	});

	it("keeps address for a channel type that still uses it", async () => {
		const { repository, teamId, userId } = setup();

		const created = await repository.create({ teamId, userId, type: "email", notificationName: "Ops", address: "alerts@example.com" });

		expect(created.address).toBe("alerts@example.com");
		expect(created).not.toHaveProperty("webhookUrl");
		expect(created.webhookUrlSet).toBe(false);
	});
});
