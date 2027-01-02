import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { ZodError } from "zod";
import NotificationController from "../../src/api/controllers/notificationController.ts";
import { NotificationModel } from "../../src/domain/notifications/notification.model.ts";
import MongoNotificationsRepository from "../../src/domain/notifications/notification.repository.mongo.ts";
import { NotificationsService } from "../../src/domain/notifications/notification.service.ts";
import type { NotificationChannel } from "../../src/domain/notifications/notification.type.ts";
import { NotificationChannels } from "../../src/domain/notifications/notification.type.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";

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
const SECRET_FIELDS = ["accessToken", "webhookUrl", "topic"] as const;
const SLACK_URL = "https://hooks.example.com/services/T000/B000";

const TELEGRAM = { type: "telegram", notificationName: "Telegram", address: "-100", accessToken: "bot-token", telegramThreadId: "42" };
const SLACK = { type: "slack", notificationName: "#alerts", webhookUrl: SLACK_URL };
const NTFY = { type: "ntfy", notificationName: "ntfy", address: "https://ntfy.example.com", topic: "alerts-topic" };
const NTFY_WITH_TOKEN = { ...NTFY, ntfyAuthType: "token", accessToken: "ntfy-token" };
const EMAIL = { type: "email", notificationName: "Ops", address: "ops@example.com" };
const PAGER_DUTY = { type: "pager_duty", notificationName: "PagerDuty", accessToken: "integration-key" };

const createProvider = () => ({
	sendMessage: jest.fn<(notification: Record<string, unknown>) => Promise<boolean>>().mockResolvedValue(true),
	sendTestAlert: jest.fn<(notification: Record<string, unknown>) => Promise<boolean>>().mockResolvedValue(true),
});

const setup = () => {
	const repository = new MongoNotificationsRepository();
	const providers = Object.fromEntries(NotificationChannels.map((type) => [type, createProvider()])) as Record<
		NotificationChannel,
		ReturnType<typeof createProvider>
	>;
	const service = new NotificationsService({
		notificationsRepository: repository,
		monitorsRepository: { removeNotificationFromMonitors: jest.fn() },
		providers,
		settingsService: { getSettings: jest.fn().mockReturnValue({ clientHost: "https://app.example.com" }) },
		logger: createMockLogger(),
		notificationMessageBuilder: { buildMessage: jest.fn().mockReturnValue({ type: "monitor_down", content: { title: "Down" } }) },
	} as any);
	const findMonitorById = jest.fn<(monitorId: string, teamId: string) => Promise<{ id: string; notifications: string[] }>>();
	const controller = new NotificationController(service, { findById: findMonitorById } as any);
	const teamId = newId();
	const userId = newId();

	const call = async (handler: (req: any, res: any) => Promise<void>, body: unknown, params: Record<string, string> = {}, team = teamId) => {
		const res = { json: jest.fn() };
		await handler({ body, params, user: { teamId: team, id: userId } }, res);
		return (res.json as jest.Mock).mock.calls[0][0] as { success: boolean; msg: string; data: Record<string, any> };
	};

	const create = async (body: Record<string, unknown>) => (await call(controller.createNotification, body)).data;
	const edit = (id: string, body: Record<string, unknown>, team = teamId) => call(controller.editNotification, body, { id }, team);
	const test = (body: Record<string, unknown>, team = teamId) => call(controller.testNotification, body, {}, team);
	const storedDoc = (id: string) => NotificationModel.collection.findOne({ _id: new mongoose.Types.ObjectId(id) });

	const testAll = (monitorId: string, team = teamId) => call(controller.testAllNotifications, { monitorId }, {}, team);

	return { repository, service, controller, providers, teamId, userId, call, create, edit, test, testAll, findMonitorById, storedDoc };
};

const expectNoSecrets = (channel: Record<string, unknown>) => {
	for (const field of SECRET_FIELDS) {
		expect(channel).not.toHaveProperty(field);
	}
};

describe("notification secrets — reading", () => {
	it.each([
		["telegram", TELEGRAM, { accessTokenSet: true, webhookUrlSet: false, topicSet: false }],
		["slack", SLACK, { accessTokenSet: false, webhookUrlSet: true, topicSet: false }],
		["ntfy", NTFY, { accessTokenSet: false, webhookUrlSet: false, topicSet: true }],
		["ntfy with a token", NTFY_WITH_TOKEN, { accessTokenSet: true, webhookUrlSet: false, topicSet: true }],
		["pager_duty", PAGER_DUTY, { accessTokenSet: true, webhookUrlSet: false, topicSet: false }],
		["email", EMAIL, { accessTokenSet: false, webhookUrlSet: false, topicSet: false }],
	])("returns a created %s channel with its flags and no secret", async (_label, body, flags) => {
		const { create } = setup();

		const created = await create(body);

		expectNoSecrets(created);
		expect(created).toMatchObject(flags);
	});

	it("returns no secret from get by id, list or edit", async () => {
		const { create, call, controller, edit } = setup();
		const telegram = await create(TELEGRAM);
		await create(SLACK);
		await create(NTFY);

		const byId = (await call(controller.getNotificationById, undefined, { id: telegram.id })).data;
		const listed = (await call(controller.getNotificationsByTeamId, undefined)).data as unknown as Record<string, unknown>[];
		const edited = (await edit(telegram.id, { type: "telegram", notificationName: "Renamed" })).data;

		expect(listed).toHaveLength(3);
		for (const channel of [byId, edited, ...listed]) {
			expectNoSecrets(channel);
		}
		expect(byId.accessTokenSet).toBe(true);
	});

	it("reads all three flags as false on a document written before they existed", async () => {
		const { repository, teamId } = setup();
		const _id = new mongoose.Types.ObjectId();
		await NotificationModel.collection.insertOne({
			_id,
			teamId: new mongoose.Types.ObjectId(teamId),
			userId: new mongoose.Types.ObjectId(),
			type: "telegram",
			notificationName: "Old",
			address: "-100",
			accessToken: "bot-token",
			createdAt: new Date(),
			updatedAt: new Date(),
		});

		const found = await repository.findById(_id.toString(), teamId);

		expect(found).toMatchObject({ accessTokenSet: false, webhookUrlSet: false, topicSet: false });
		expectNoSecrets(found);
	});

	it("does not load the secrets in an ordinary model query", async () => {
		const { create } = setup();
		const created = await create(NTFY_WITH_TOKEN);

		const doc = await NotificationModel.findById(created.id);

		expect(doc?.accessToken).toBeUndefined();
		expect(doc?.topic).toBeUndefined();
		expect(doc?.topicSet).toBe(true);
	});
});

describe("notification secrets — create", () => {
	it("still refuses a channel that is missing what its type needs, and stores nothing", async () => {
		const { create } = setup();

		await expect(create({ type: "telegram", notificationName: "Telegram", address: "-100", accessToken: "" })).rejects.toThrow(ZodError);
		await expect(create({ type: "telegram", notificationName: "Telegram", address: "-100" })).rejects.toThrow(ZodError);

		expect(await NotificationModel.countDocuments({})).toBe(0);
	});

	it("still refuses a body with no type or no name", async () => {
		const { create } = setup();

		await expect(create({ notificationName: "x", webhookUrl: "https://hooks.example.com/x" })).rejects.toThrow(ZodError);
		await expect(create({ type: "slack", webhookUrl: "https://hooks.example.com/x" })).rejects.toThrow(ZodError);
	});

	it("still drops a field the type does not use", async () => {
		const { create, storedDoc } = setup();

		const created = await create({ ...SLACK, address: "stray", topic: "stray", accessToken: "stray" });

		const doc = await storedDoc(created.id);
		expect(doc).not.toHaveProperty("address");
		expect(doc).not.toHaveProperty("topic");
		expect(doc).not.toHaveProperty("accessToken");
		expect(doc).toMatchObject({ webhookUrlSet: true, topicSet: false, accessTokenSet: false });
	});
});

describe("notification secrets — finders", () => {
	it("finds a channel's three credentials", async () => {
		const { create, repository, teamId } = setup();
		const created = await create(NTFY_WITH_TOKEN);

		const credentials = await repository.findCredentialsById(created.id, teamId);

		expect(credentials).toEqual({ accessToken: "ntfy-token", webhookUrl: undefined, topic: "alerts-topic" });
	});

	it("finds null for another team's channel and for an id that does not exist", async () => {
		const { create, repository, teamId } = setup();
		const created = await create(TELEGRAM);

		expect(await repository.findCredentialsById(created.id, newId())).toBeNull();
		expect(await repository.findCredentialsById(newId(), teamId)).toBeNull();
	});

	it("finds one entry for each id that exists", async () => {
		const { create, repository } = setup();
		const telegram = await create(TELEGRAM);
		const slack = await create(SLACK);

		const credentials = await repository.findCredentialsByIds([telegram.id, slack.id, newId()]);

		expect(credentials).toHaveLength(2);
		expect(credentials).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ id: telegram.id, accessToken: "bot-token" }),
				expect.objectContaining({ id: slack.id, webhookUrl: SLACK_URL }),
			])
		);
	});
});

describe("notification secrets — edit, same type", () => {
	it("keeps the token and chat id when only the name is sent", async () => {
		const { create, edit, storedDoc } = setup();
		const created = await create(TELEGRAM);

		const response = await edit(created.id, { type: "telegram", notificationName: "Renamed" });

		const doc = await storedDoc(created.id);
		expect(response.data.notificationName).toBe("Renamed");
		expect(doc).toMatchObject({
			notificationName: "Renamed",
			address: "-100",
			accessToken: "bot-token",
			telegramThreadId: "42",
			accessTokenSet: true,
		});
	});

	it.each([
		["an empty token", ""],
		["a token of only spaces", "   "],
	])("keeps the stored token when %s is sent", async (_label, accessToken) => {
		const { create, edit, storedDoc } = setup();
		const created = await create(TELEGRAM);

		await edit(created.id, { type: "telegram", accessToken });

		expect(await storedDoc(created.id)).toMatchObject({ accessToken: "bot-token", accessTokenSet: true });
	});

	it("replaces the token", async () => {
		const { create, edit, storedDoc } = setup();
		const created = await create(TELEGRAM);

		await edit(created.id, { type: "telegram", accessToken: "next-token" });

		expect(await storedDoc(created.id)).toMatchObject({ accessToken: "next-token", accessTokenSet: true, address: "-100" });
	});

	it("keeps a slack channel's URL when an empty one is sent, and replaces it with a new one", async () => {
		const { create, edit, storedDoc } = setup();
		const created = await create(SLACK);

		await edit(created.id, { type: "slack", webhookUrl: "" });
		expect((await storedDoc(created.id))?.webhookUrl).toBe(SLACK_URL);

		await edit(created.id, { type: "slack", webhookUrl: "https://hooks.example.com/services/next" });
		expect(await storedDoc(created.id)).toMatchObject({ webhookUrl: "https://hooks.example.com/services/next", webhookUrlSet: true });
	});

	it("keeps an ntfy channel's topic when an empty one is sent, and replaces it with a new one", async () => {
		const { create, edit, storedDoc } = setup();
		const created = await create(NTFY);

		await edit(created.id, { type: "ntfy", topic: "" });
		expect((await storedDoc(created.id))?.topic).toBe("alerts-topic");

		await edit(created.id, { type: "ntfy", topic: "next-topic" });
		expect(await storedDoc(created.id)).toMatchObject({ topic: "next-topic", topicSet: true });
	});

	it("refuses clearAccessToken on a telegram channel and keeps the token", async () => {
		const { create, edit, storedDoc } = setup();
		const created = await create(TELEGRAM);

		await expect(edit(created.id, { type: "telegram", clearAccessToken: true })).rejects.toThrow(ZodError);

		expect(await storedDoc(created.id)).toMatchObject({ accessToken: "bot-token", accessTokenSet: true });
	});

	it("refuses to turn off ntfy authentication while the stored token is kept", async () => {
		const { create, edit, storedDoc } = setup();
		const created = await create(NTFY_WITH_TOKEN);

		await expect(edit(created.id, { type: "ntfy", ntfyAuthType: "none" })).rejects.toThrow(ZodError);

		expect(await storedDoc(created.id)).toMatchObject({ accessToken: "ntfy-token", ntfyAuthType: "token" });
	});

	it("removes an ntfy channel's token with clearAccessToken", async () => {
		const { create, edit, storedDoc } = setup();
		const created = await create(NTFY_WITH_TOKEN);

		const response = await edit(created.id, { type: "ntfy", ntfyAuthType: "none", clearAccessToken: true });

		const doc = await storedDoc(created.id);
		expect(doc).not.toHaveProperty("accessToken");
		expect(doc).not.toHaveProperty("clearAccessToken");
		expect(doc).toMatchObject({ accessTokenSet: false, topic: "alerts-topic", topicSet: true, ntfyAuthType: "none" });
		expect(response.data).toMatchObject({ accessTokenSet: false, topicSet: true });
	});

	it("refuses a malformed value that is sent", async () => {
		const { create, edit, storedDoc } = setup();
		const created = await create(SLACK);

		await expect(edit(created.id, { type: "slack", webhookUrl: "not-a-url" })).rejects.toThrow(ZodError);

		expect((await storedDoc(created.id))?.webhookUrl).toBe(SLACK_URL);
	});

	it("stores an empty value for a field that is not a secret", async () => {
		const { create, edit, storedDoc } = setup();
		const created = await create(TELEGRAM);

		await edit(created.id, { type: "telegram", telegramThreadId: "" });

		expect((await storedDoc(created.id))?.telegramThreadId).toBe("");
		expect((await storedDoc(created.id))?.accessToken).toBe("bot-token");
	});
});

describe("notification secrets — edit, type changed", () => {
	it("moves a telegram channel to slack, removing the old type's fields and keeping the name", async () => {
		const { create, edit, storedDoc } = setup();
		const created = await create(TELEGRAM);

		const response = await edit(created.id, { type: "slack", webhookUrl: SLACK_URL });

		const doc = await storedDoc(created.id);
		expect(doc).toMatchObject({ type: "slack", notificationName: "Telegram", webhookUrl: SLACK_URL, webhookUrlSet: true, accessTokenSet: false });
		for (const field of ["address", "accessToken", "telegramThreadId"]) {
			expect(doc).not.toHaveProperty(field);
		}
		expect(response.data).toMatchObject({ type: "slack", webhookUrlSet: true, accessTokenSet: false });
		expectNoSecrets(response.data);
	});

	it("refuses a move to slack with no URL and writes nothing", async () => {
		const { create, edit, storedDoc } = setup();
		const created = await create(TELEGRAM);
		const before = await storedDoc(created.id);

		await expect(edit(created.id, { type: "slack" })).rejects.toThrow(ZodError);

		expect(await storedDoc(created.id)).toEqual(before);
	});

	it("does not carry the old type's token into the new type", async () => {
		const { create, edit, storedDoc } = setup();
		const created = await create(SLACK);
		const before = await storedDoc(created.id);

		await expect(edit(created.id, { type: "telegram", address: "-100" })).rejects.toThrow(ZodError);

		expect(await storedDoc(created.id)).toEqual(before);
	});

	it("does not reuse a pager_duty key as a telegram token", async () => {
		const { create, edit } = setup();
		const created = await create(PAGER_DUTY);

		await expect(edit(created.id, { type: "telegram", address: "-100" })).rejects.toThrow(ZodError);
	});

	it("removes the topic when an ntfy channel moves to slack", async () => {
		const { create, edit, storedDoc } = setup();
		const created = await create(NTFY);

		await edit(created.id, { type: "slack", webhookUrl: SLACK_URL });

		const doc = await storedDoc(created.id);
		expect(doc).not.toHaveProperty("topic");
		expect(doc).toMatchObject({ topicSet: false, webhookUrlSet: true });
	});
});

describe("notification secrets — edit, other team", () => {
	it("answers 404 and writes nothing", async () => {
		const { create, edit, storedDoc } = setup();
		const created = await create(TELEGRAM);
		const before = await storedDoc(created.id);

		await expect(edit(created.id, { type: "telegram", notificationName: "Stolen" }, newId())).rejects.toMatchObject({ status: 404 });

		expect(await storedDoc(created.id)).toEqual(before);
	});
});

describe("notification secrets — test send", () => {
	it("uses the stored credentials when given an id and a type", async () => {
		const { create, test, providers } = setup();
		const created = await create(TELEGRAM);

		const response = await test({ id: created.id, type: "telegram" });

		expect(response.success).toBe(true);
		expect(providers.telegram.sendTestAlert.mock.calls[0][0]).toMatchObject({ address: "-100", accessToken: "bot-token" });
	});

	it("uses a new URL sent with the id and leaves the stored one alone", async () => {
		const { create, test, providers, storedDoc } = setup();
		const created = await create(SLACK);

		await test({ id: created.id, type: "slack", webhookUrl: "https://hooks.example.com/services/trial" });

		expect(providers.slack.sendTestAlert.mock.calls[0][0]).toMatchObject({ webhookUrl: "https://hooks.example.com/services/trial" });
		expect((await storedDoc(created.id))?.webhookUrl).toBe(SLACK_URL);
	});

	it("uses the stored topic for an ntfy channel", async () => {
		const { create, test, providers } = setup();
		const created = await create(NTFY);

		await test({ id: created.id, type: "ntfy" });

		expect(providers.ntfy.sendTestAlert.mock.calls[0][0]).toMatchObject({ topic: "alerts-topic", address: "https://ntfy.example.com" });
	});

	it("writes nothing", async () => {
		const { create, test, storedDoc } = setup();
		const created = await create(TELEGRAM);
		const before = await storedDoc(created.id);

		await test({ id: created.id, type: "telegram", notificationName: "Trial", accessToken: "trial-token" });

		expect(await storedDoc(created.id)).toEqual(before);
	});

	it("sends a whole channel given with no id", async () => {
		const { test, providers } = setup();

		const response = await test(SLACK);

		expect(response.success).toBe(true);
		expect(providers.slack.sendTestAlert.mock.calls[0][0]).toMatchObject({ webhookUrl: SLACK_URL });
	});

	it("refuses a channel with no id and a credential missing, and sends nothing", async () => {
		const { test, providers } = setup();

		await expect(test({ type: "telegram", notificationName: "Telegram", address: "-100" })).rejects.toThrow(ZodError);

		expect(providers.telegram.sendTestAlert).not.toHaveBeenCalled();
	});

	it("answers 404 for another team's id and sends nothing", async () => {
		const { create, test, providers } = setup();
		const created = await create(TELEGRAM);

		await expect(test({ id: created.id, type: "telegram" }, newId())).rejects.toMatchObject({ status: 404 });

		expect(providers.telegram.sendTestAlert).not.toHaveBeenCalled();
	});
});

describe("notification secrets — test every channel on a monitor", () => {
	it("answers success true when every channel sends", async () => {
		const { create, testAll, findMonitorById, providers, teamId } = setup();
		const slack = await create(SLACK);
		const telegram = await create(TELEGRAM);
		findMonitorById.mockResolvedValue({ id: "m1", notifications: [slack.id, telegram.id] });

		const response = await testAll("m1");

		expect(response).toEqual({ success: true, msg: "All notifications sent successfully" });
		expect(findMonitorById).toHaveBeenCalledWith("m1", teamId);
		expect(providers.slack.sendTestAlert).toHaveBeenCalledTimes(1);
		expect(providers.telegram.sendTestAlert).toHaveBeenCalledTimes(1);
	});

	it("answers success false with a message when one channel fails, and does not throw", async () => {
		const { create, testAll, findMonitorById, providers } = setup();
		const slack = await create(SLACK);
		const telegram = await create(TELEGRAM);
		findMonitorById.mockResolvedValue({ id: "m1", notifications: [slack.id, telegram.id] });
		providers.telegram.sendTestAlert.mockResolvedValue(false);

		const response = await testAll("m1");

		expect(response).toEqual({ success: false, msg: "One or more notifications could not be sent — check each channel's details." });
		expect(providers.slack.sendTestAlert).toHaveBeenCalledTimes(1);
	});

	it("answers success false when a provider throws, and still tries the other channels", async () => {
		const { create, testAll, findMonitorById, providers } = setup();
		const slack = await create(SLACK);
		const telegram = await create(TELEGRAM);
		findMonitorById.mockResolvedValue({ id: "m1", notifications: [slack.id, telegram.id] });
		providers.slack.sendTestAlert.mockRejectedValue(new Error("connect ECONNREFUSED"));

		const response = await testAll("m1");

		expect(response.success).toBe(false);
		expect(providers.telegram.sendTestAlert).toHaveBeenCalledTimes(1);
	});

	it("still answers 400 for a monitor with no channels, and sends nothing", async () => {
		const { testAll, findMonitorById, providers } = setup();
		findMonitorById.mockResolvedValue({ id: "m1", notifications: [] });

		await expect(testAll("m1")).rejects.toMatchObject({ status: 400 });

		expect(providers.slack.sendTestAlert).not.toHaveBeenCalled();
	});

	it("still refuses a body with no monitorId", async () => {
		const { call, controller, findMonitorById } = setup();

		await expect(call(controller.testAllNotifications, {})).rejects.toThrow(ZodError);

		expect(findMonitorById).not.toHaveBeenCalled();
	});
});

describe("notification secrets — matrix", () => {
	it("stores a matrix channel without an address sent with it", async () => {
		const { create, storedDoc } = setup();

		const created = await create({
			type: "matrix",
			notificationName: "Matrix",
			homeserverUrl: "https://matrix.example.com",
			roomId: "!room:example.com",
			accessToken: "syt_token",
			address: "stray",
		});

		const doc = await storedDoc(created.id);
		expect(doc).not.toHaveProperty("address");
		expect(doc).toMatchObject({ type: "matrix", roomId: "!room:example.com", accessTokenSet: true });
	});

	it("removes an address a matrix channel had stored, when it is next edited", async () => {
		const { create, edit, storedDoc } = setup();
		const created = await create({
			type: "matrix",
			notificationName: "Matrix",
			homeserverUrl: "https://matrix.example.com",
			roomId: "!room:example.com",
			accessToken: "syt_token",
		});
		await NotificationModel.collection.updateOne({ _id: new mongoose.Types.ObjectId(created.id) }, { $set: { address: "legacy" } });

		await edit(created.id, { type: "matrix", notificationName: "Renamed" });

		const doc = await storedDoc(created.id);
		expect(doc).not.toHaveProperty("address");
		expect(doc).toMatchObject({ notificationName: "Renamed", accessToken: "syt_token", homeserverUrl: "https://matrix.example.com" });
	});
});

describe("notification secrets — sending an alert", () => {
	it("gives each provider its channel's credentials", async () => {
		const { create, service, providers } = setup();
		const slack = await create(SLACK);
		const telegram = await create(TELEGRAM);
		const ntfy = await create(NTFY);
		const pagerDuty = await create(PAGER_DUTY);
		const monitor = { id: newId(), name: "Monitor", type: "http", notifications: [slack.id, telegram.id, ntfy.id, pagerDuty.id] };

		const sent = await service.handleNotifications(monitor as any, {} as any, { transition: "status_down" } as any);

		expect(sent).toBe(true);
		expect(providers.slack.sendMessage.mock.calls[0][0]).toMatchObject({ webhookUrl: SLACK_URL });
		expect(providers.telegram.sendMessage.mock.calls[0][0]).toMatchObject({ accessToken: "bot-token", address: "-100" });
		expect(providers.ntfy.sendMessage.mock.calls[0][0]).toMatchObject({ topic: "alerts-topic" });
		expect(providers.pager_duty.sendMessage.mock.calls[0][0]).toMatchObject({ accessToken: "integration-key" });
	});

	it("gives each provider its credentials when testing every channel", async () => {
		const { create, service, providers } = setup();
		const slack = await create(SLACK);
		const telegram = await create(TELEGRAM);

		const result = await service.testAllNotifications([slack.id, telegram.id]);

		expect(result).toBe(true);
		expect(providers.slack.sendTestAlert.mock.calls[0][0]).toMatchObject({ webhookUrl: SLACK_URL });
		expect(providers.telegram.sendTestAlert.mock.calls[0][0]).toMatchObject({ accessToken: "bot-token" });
	});
});
