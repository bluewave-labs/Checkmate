import { describe, expect, it, jest, beforeEach } from "@jest/globals";
import { NotificationsService } from "../../../src/domain/notifications/notification.service.ts";
import { notificationErrors } from "../../../src/domain/notifications/notification.errors.ts";
import { createMockLogger } from "../../helpers/createMockLogger.ts";
import type { Monitor } from "../../../src/domain/monitors/monitor.type.ts";
import type { Notification } from "../../../src/domain/notifications/notification.type.ts";
import type { Check } from "../../../src/domain/checks/check.type.ts";
import type { MonitorActionDecision } from "../../../src/worker/worker.interface.ts";

// ── Helpers ──────────────────────────────────────────────────────────────────

const createProvider = () => ({
	sendMessage: jest.fn<() => Promise<boolean>>().mockResolvedValue(true),
	sendTestAlert: jest.fn<() => Promise<boolean>>().mockResolvedValue(true),
});

const createNotificationsRepo = () => ({
	create: jest.fn(),
	findById: jest.fn(),
	findNotificationsByIds: jest.fn(),
	findByTeamId: jest.fn(),
	findCredentialsById: jest.fn<() => Promise<unknown>>().mockResolvedValue(null),
	findCredentialsByIds: jest.fn<() => Promise<unknown[]>>().mockResolvedValue([]),
	updateById: jest.fn(),
	deleteById: jest.fn(),
});

const createMonitorsRepo = () => ({
	removeNotificationFromMonitors: jest.fn(),
});

const createSettingsService = (clientHost = "https://app.example.com") => ({
	getSettings: jest.fn().mockReturnValue({ clientHost }),
});

const createMessageBuilder = () => ({
	buildMessage: jest.fn().mockReturnValue({ type: "monitor_down", content: { title: "Down" } }),
	buildThresholdBreachMessage: jest.fn(),
});

const createService = (overrides?: Record<string, unknown>) => {
	const logger = createMockLogger();
	const notificationsRepository = createNotificationsRepo();
	const monitorsRepository = createMonitorsRepo();
	const webhookProvider = createProvider();
	const emailProvider = createProvider();
	const slackProvider = createProvider();
	const discordProvider = createProvider();
	const pagerDutyProvider = createProvider();
	const matrixProvider = createProvider();
	const teamsProvider = createProvider();
	const telegramProvider = createProvider();
	const pushoverProvider = createProvider();
	const twilioProvider = createProvider();
	const ntfyProvider = createProvider();
	const settingsService = createSettingsService();
	const notificationMessageBuilder = createMessageBuilder();

	const defaults = {
		logger,
		notificationsRepository,
		monitorsRepository,
		webhookProvider,
		emailProvider,
		slackProvider,
		discordProvider,
		pagerDutyProvider,
		matrixProvider,
		teamsProvider,
		telegramProvider,
		pushoverProvider,
		twilioProvider,
		ntfyProvider,
		settingsService,
		notificationMessageBuilder,
		...overrides,
	};

	const service = new NotificationsService({
		notificationsRepository: defaults.notificationsRepository,
		monitorsRepository: defaults.monitorsRepository,
		providers: {
			webhook: defaults.webhookProvider,
			email: defaults.emailProvider,
			slack: defaults.slackProvider,
			discord: defaults.discordProvider,
			pager_duty: defaults.pagerDutyProvider,
			matrix: defaults.matrixProvider,
			teams: defaults.teamsProvider,
			telegram: defaults.telegramProvider,
			pushover: defaults.pushoverProvider,
			twilio: defaults.twilioProvider,
			ntfy: defaults.ntfyProvider,
		},
		settingsService: defaults.settingsService,
		logger: defaults.logger,
		notificationMessageBuilder: defaults.notificationMessageBuilder,
	} as any);

	return { service, ...defaults };
};

const makeNotification = (overrides?: Partial<Notification>): Notification =>
	({
		id: "notif-1",
		userId: "user-1",
		teamId: "team-1",
		type: "email",
		notificationName: "Email Alert",
		address: "test@example.com",
		createdAt: "2026-01-01T00:00:00Z",
		updatedAt: "2026-01-01T00:00:00Z",
		...overrides,
	}) as Notification;

const makeMonitor = (overrides?: Partial<Monitor>): Monitor =>
	({
		id: "mon-1",
		teamId: "team-1",
		name: "Test Monitor",
		type: "http",
		notifications: ["notif-1"],
		...overrides,
	}) as Monitor;

const makeDecision = (overrides?: Partial<MonitorActionDecision>): MonitorActionDecision => ({
	transition: "status_down",
	...overrides,
});

const makeCheck = (overrides?: Partial<Check>): Check => ({
	id: "check-1",
	metadata: { monitorId: "mon-1", teamId: "team-1", type: "http" },
	status: false,
	responseTime: 100,
	statusCode: 500,
	message: "Internal Server Error",
	createdAt: "2026-01-01T00:00:00Z",
	updatedAt: "2026-01-01T00:00:00Z",
	...overrides,
});

// ── Tests ────────────────────────────────────────────────────────────────────

describe("NotificationsService", () => {
	// ── handleNotifications ───────────────────────────────────────────────────

	describe("handleNotifications", () => {
		it("returns false when there is no transition", async () => {
			const { service } = createService();
			const result = await service.handleNotifications(makeMonitor(), makeCheck(), makeDecision({ transition: null }));
			expect(result).toBe(false);
		});

		it("sends notifications to all configured providers and returns true", async () => {
			const { service, notificationsRepository, emailProvider } = createService();
			(notificationsRepository.findNotificationsByIds as jest.Mock).mockResolvedValue([makeNotification({ type: "email" })]);

			const result = await service.handleNotifications(makeMonitor(), makeCheck(), makeDecision());

			expect(result).toBe(true);
			expect(emailProvider.sendMessage).toHaveBeenCalledTimes(1);
		});

		it("routes to correct provider for each notification type", async () => {
			const types = ["webhook", "slack", "matrix", "pager_duty", "discord", "email", "teams", "telegram", "pushover", "twilio", "ntfy"] as const;
			for (const type of types) {
				const deps = createService();
				(deps.notificationsRepository.findNotificationsByIds as jest.Mock).mockResolvedValue([makeNotification({ type })]);

				await deps.service.handleNotifications(makeMonitor(), makeCheck(), makeDecision());

				const providerMap: Record<string, ReturnType<typeof createProvider>> = {
					webhook: deps.webhookProvider,
					slack: deps.slackProvider,
					matrix: deps.matrixProvider,
					pager_duty: deps.pagerDutyProvider,
					discord: deps.discordProvider,
					email: deps.emailProvider,
					teams: deps.teamsProvider,
					telegram: deps.telegramProvider,
					pushover: deps.pushoverProvider,
					twilio: deps.twilioProvider,
					ntfy: deps.ntfyProvider,
				};
				expect(providerMap[type].sendMessage).toHaveBeenCalledTimes(1);
			}
		});

		it("returns false and logs warning for unknown notification type", async () => {
			const { service, notificationsRepository, logger } = createService();
			(notificationsRepository.findNotificationsByIds as jest.Mock).mockResolvedValue([makeNotification({ type: "carrier_pigeon" as any })]);

			const result = await service.handleNotifications(makeMonitor(), makeCheck(), makeDecision());

			expect(result).toBe(false);
			expect(logger.warn).toHaveBeenCalledWith({ type: "carrier_pigeon" }, "Unknown notification type");
		});

		it("returns false and logs warning when notificationMessage is undefined", async () => {
			const notificationMessageBuilder = createMessageBuilder();
			notificationMessageBuilder.buildMessage.mockReturnValue(undefined);
			const { service, notificationsRepository, logger } = createService({ notificationMessageBuilder });
			(notificationsRepository.findNotificationsByIds as jest.Mock).mockResolvedValue([makeNotification()]);

			const result = await service.handleNotifications(makeMonitor(), makeCheck(), makeDecision());

			expect(result).toBe(false);
			expect(logger.warn).toHaveBeenCalledWith("Notification message not provided");
		});

		it("handles monitors with no notification IDs", async () => {
			const { service, notificationsRepository } = createService();
			(notificationsRepository.findNotificationsByIds as jest.Mock).mockResolvedValue([]);

			const result = await service.handleNotifications(makeMonitor({ notifications: undefined as any }), makeCheck(), makeDecision());

			expect(result).toBe(true);
			expect(notificationsRepository.findNotificationsByIds).toHaveBeenCalledWith([]);
		});

		it("returns false and logs when some notifications fail", async () => {
			const { service, notificationsRepository, emailProvider, slackProvider, logger } = createService();
			(notificationsRepository.findNotificationsByIds as jest.Mock).mockResolvedValue([
				makeNotification({ id: "n1", type: "email" }),
				makeNotification({ id: "n2", type: "slack" }),
			]);
			emailProvider.sendMessage.mockResolvedValue(true);
			slackProvider.sendMessage.mockResolvedValue(false);

			const result = await service.handleNotifications(makeMonitor(), makeCheck(), makeDecision());

			expect(result).toBe(false);
			expect(logger.warn).toHaveBeenCalledWith({ succeeded: 1, failed: 1 }, "Notification send completed with failures");
		});

		it("uses fallback clientHost when settings.clientHost is empty", async () => {
			const settingsService = createSettingsService("");
			const { service, notificationsRepository, notificationMessageBuilder } = createService({ settingsService });
			(notificationsRepository.findNotificationsByIds as jest.Mock).mockResolvedValue([makeNotification()]);

			await service.handleNotifications(makeMonitor(), makeCheck(), makeDecision());

			expect(notificationMessageBuilder.buildMessage).toHaveBeenCalledWith(
				expect.anything(),
				expect.anything(),
				expect.anything(),
				"Host not defined"
			);
		});
	});

	// ── sendTestNotification ─────────────────────────────────────────────────

	describe("sendTestNotification", () => {
		it.each([
			["email"],
			["slack"],
			["discord"],
			["pager_duty"],
			["matrix"],
			["webhook"],
			["teams"],
			["telegram"],
			["pushover"],
			["twilio"],
			["ntfy"],
		] as const)("routes %s to the correct provider", async (type) => {
			const deps = createService();
			const notification = makeNotification({ type: type as any });

			const result = await deps.service.sendTestNotification(notification);

			expect(result).toBe(true);
			const providerMap: Record<string, ReturnType<typeof createProvider>> = {
				webhook: deps.webhookProvider,
				slack: deps.slackProvider,
				matrix: deps.matrixProvider,
				pager_duty: deps.pagerDutyProvider,
				discord: deps.discordProvider,
				email: deps.emailProvider,
				teams: deps.teamsProvider,
				telegram: deps.telegramProvider,
				pushover: deps.pushoverProvider,
				twilio: deps.twilioProvider,
				ntfy: deps.ntfyProvider,
			};
			expect(providerMap[type].sendTestAlert).toHaveBeenCalledWith(notification);
		});

		it("returns false for unknown notification type", async () => {
			const { service } = createService();
			const result = await service.sendTestNotification(makeNotification({ type: "unknown" as any }));
			expect(result).toBe(false);
		});
	});

	// ── testAllNotifications ─────────────────────────────────────────────────

	describe("testAllNotifications", () => {
		it("returns true when all test alerts succeed", async () => {
			const { service, notificationsRepository } = createService();
			(notificationsRepository.findNotificationsByIds as jest.Mock).mockResolvedValue([
				makeNotification({ type: "email" }),
				makeNotification({ type: "slack" }),
			]);

			const result = await service.testAllNotifications(["notif-1", "notif-2"]);
			expect(result).toBe(true);
		});

		it("returns false when any test alert fails", async () => {
			const { service, notificationsRepository, emailProvider } = createService();
			emailProvider.sendTestAlert.mockResolvedValue(false);
			(notificationsRepository.findNotificationsByIds as jest.Mock).mockResolvedValue([makeNotification({ type: "email" })]);

			const result = await service.testAllNotifications(["notif-1"]);
			expect(result).toBe(false);
		});

		it("counts a provider that throws as a failed test and still tests the others", async () => {
			const { service, notificationsRepository, emailProvider, slackProvider, logger } = createService();
			emailProvider.sendTestAlert.mockRejectedValue(new Error("Email is not configured. Set the system email host in settings."));
			(notificationsRepository.findNotificationsByIds as jest.Mock).mockResolvedValue([
				makeNotification({ type: "email" }),
				makeNotification({ type: "slack" }),
			]);

			const result = await service.testAllNotifications(["notif-1", "notif-2"]);

			expect(result).toBe(false);
			expect(slackProvider.sendTestAlert).toHaveBeenCalled();
			expect(logger.warn).toHaveBeenCalledWith(
				expect.objectContaining({ err: new Error("Email is not configured. Set the system email host in settings."), type: "email" }),
				"Test notification failed"
			);
		});
	});

	describe("credentials when sending", () => {
		const channels = [
			makeNotification({ id: "slack-1", type: "slack", address: undefined }),
			makeNotification({ id: "telegram-1", type: "telegram", address: "-100" }),
			makeNotification({ id: "ntfy-1", type: "ntfy", address: "https://ntfy.example.com" }),
		];
		const credentials = [
			{ id: "slack-1", webhookUrl: "https://hooks.example.com/slack" },
			{ id: "telegram-1", accessToken: "bot-token" },
			{ id: "ntfy-1", topic: "alerts-topic", accessToken: "ntfy-token" },
		];
		const ids = channels.map((channel) => channel.id);

		it("gives each provider its channel with the stored credentials for an alert", async () => {
			const { service, notificationsRepository, slackProvider, telegramProvider, ntfyProvider } = createService();
			(notificationsRepository.findNotificationsByIds as jest.Mock).mockResolvedValue(channels);
			(notificationsRepository.findCredentialsByIds as jest.Mock).mockResolvedValue(credentials);

			await service.handleNotifications(makeMonitor({ notifications: ids }), makeCheck(), makeDecision());

			expect(notificationsRepository.findCredentialsByIds).toHaveBeenCalledWith(ids);
			expect((slackProvider.sendMessage as jest.Mock).mock.calls[0][0]).toMatchObject({
				id: "slack-1",
				webhookUrl: "https://hooks.example.com/slack",
			});
			expect((telegramProvider.sendMessage as jest.Mock).mock.calls[0][0]).toMatchObject({
				id: "telegram-1",
				address: "-100",
				accessToken: "bot-token",
			});
			expect((ntfyProvider.sendMessage as jest.Mock).mock.calls[0][0]).toMatchObject({
				id: "ntfy-1",
				topic: "alerts-topic",
				accessToken: "ntfy-token",
			});
		});

		it("does not give one channel another channel's credentials", async () => {
			const { service, notificationsRepository, slackProvider } = createService();
			(notificationsRepository.findNotificationsByIds as jest.Mock).mockResolvedValue(channels);
			(notificationsRepository.findCredentialsByIds as jest.Mock).mockResolvedValue(credentials);

			await service.handleNotifications(makeMonitor({ notifications: ids }), makeCheck(), makeDecision());

			const sent = (slackProvider.sendMessage as jest.Mock).mock.calls[0][0] as Notification;
			expect(sent.accessToken).toBeUndefined();
			expect(sent.topic).toBeUndefined();
		});

		it("still sends a channel the credential finder returns nothing for", async () => {
			const { service, notificationsRepository, slackProvider } = createService();
			(notificationsRepository.findNotificationsByIds as jest.Mock).mockResolvedValue([channels[0]]);

			await service.handleNotifications(makeMonitor({ notifications: ["slack-1"] }), makeCheck(), makeDecision());

			const sent = (slackProvider.sendMessage as jest.Mock).mock.calls[0][0] as Notification;
			expect(sent.id).toBe("slack-1");
			expect(sent.webhookUrl).toBeUndefined();
		});

		it("gives each provider the stored credentials for a test of all channels", async () => {
			const { service, notificationsRepository, slackProvider, telegramProvider, ntfyProvider } = createService();
			(notificationsRepository.findNotificationsByIds as jest.Mock).mockResolvedValue(channels);
			(notificationsRepository.findCredentialsByIds as jest.Mock).mockResolvedValue(credentials);

			await service.testAllNotifications(ids);

			expect((slackProvider.sendTestAlert as jest.Mock).mock.calls[0][0]).toMatchObject({ webhookUrl: "https://hooks.example.com/slack" });
			expect((telegramProvider.sendTestAlert as jest.Mock).mock.calls[0][0]).toMatchObject({ accessToken: "bot-token" });
			expect((ntfyProvider.sendTestAlert as jest.Mock).mock.calls[0][0]).toMatchObject({ topic: "alerts-topic" });
		});
	});

	describe("createNotification", () => {
		const createdWith = (notificationsRepository: ReturnType<typeof createNotificationsRepo>) =>
			(notificationsRepository.create as jest.Mock).mock.calls[0][0] as Partial<Notification>;

		it("sets userId and teamId and delegates to repository", async () => {
			const created = makeNotification();
			const { service, notificationsRepository } = createService();
			(notificationsRepository.create as jest.Mock).mockResolvedValue(created);

			const result = await service.createNotification({ type: "email", address: "a@b.com" }, "user-1", "team-1");

			expect(result).toBe(created);
			expect(notificationsRepository.create).toHaveBeenCalledWith(expect.objectContaining({ userId: "user-1", teamId: "team-1", type: "email" }));
		});

		it.each([
			["telegram", { type: "telegram", address: "-100", accessToken: "bot-token" }, { accessTokenSet: true, webhookUrlSet: false, topicSet: false }],
			["slack", { type: "slack", webhookUrl: "https://hooks.example.com/slack" }, { accessTokenSet: false, webhookUrlSet: true, topicSet: false }],
			["ntfy without a token", { type: "ntfy", topic: "alerts-topic" }, { accessTokenSet: false, webhookUrlSet: false, topicSet: true }],
			[
				"ntfy with a token",
				{ type: "ntfy", topic: "alerts-topic", accessToken: "t" },
				{ accessTokenSet: true, webhookUrlSet: false, topicSet: true },
			],
			["email", { type: "email", address: "a@b.com" }, { accessTokenSet: false, webhookUrlSet: false, topicSet: false }],
		] as const)("writes the secret flags for a %s channel", async (_label, channel, flags) => {
			const { service, notificationsRepository } = createService();

			await service.createNotification({ ...channel }, "user-1", "team-1");

			expect(createdWith(notificationsRepository)).toMatchObject(flags);
		});

		it("writes accessTokenSet false for a token of only spaces", async () => {
			const { service, notificationsRepository } = createService();

			await service.createNotification({ type: "ntfy", topic: "alerts-topic", accessToken: "   " }, "user-1", "team-1");

			expect(createdWith(notificationsRepository).accessTokenSet).toBe(false);
		});

		it("does not let a caller's flag stand without the secret", async () => {
			const { service, notificationsRepository } = createService();

			await service.createNotification({ type: "email", address: "a@b.com", accessTokenSet: true, webhookUrlSet: true }, "user-1", "team-1");

			expect(createdWith(notificationsRepository)).toMatchObject({ accessTokenSet: false, webhookUrlSet: false, topicSet: false });
		});
	});

	describe("mergeWithStored", () => {
		const telegram = makeNotification({
			type: "telegram",
			notificationName: "Telegram",
			address: "-100",
			telegramThreadId: "42",
			accessTokenSet: true,
			webhookUrlSet: false,
			topicSet: false,
		});
		const slack = makeNotification({ type: "slack", notificationName: "Slack", address: undefined, webhookUrlSet: true });
		const ntfy = makeNotification({ type: "ntfy", notificationName: "ntfy", address: "https://ntfy.example.com", topicSet: true });

		const setup = (stored: Notification, credentials: Record<string, string> | null) => {
			const deps = createService();
			(deps.notificationsRepository.findById as jest.Mock).mockResolvedValue(stored);
			(deps.notificationsRepository.findCredentialsById as jest.Mock).mockResolvedValue(credentials);
			return deps;
		};

		it("fills in the stored fields and token when only the name is sent", async () => {
			const { service, notificationsRepository } = setup(telegram, { accessToken: "stored-token" });

			const merged = await service.mergeWithStored("notif-1", "team-1", { type: "telegram", notificationName: "Renamed" });

			expect(notificationsRepository.findById).toHaveBeenCalledWith("notif-1", "team-1");
			expect(notificationsRepository.findCredentialsById).toHaveBeenCalledWith("notif-1", "team-1");
			expect(merged).toMatchObject({ type: "telegram", notificationName: "Renamed", address: "-100", accessToken: "stored-token" });
		});

		it.each([
			["an empty token", ""],
			["a token of only spaces", "   "],
		])("keeps the stored token when %s is sent", async (_label, accessToken) => {
			const { service } = setup(telegram, { accessToken: "stored-token" });

			const merged = await service.mergeWithStored("notif-1", "team-1", { type: "telegram", accessToken });

			expect(merged.accessToken).toBe("stored-token");
		});

		it("uses a new token", async () => {
			const { service } = setup(telegram, { accessToken: "stored-token" });

			const merged = await service.mergeWithStored("notif-1", "team-1", { type: "telegram", accessToken: "next-token" });

			expect(merged.accessToken).toBe("next-token");
		});

		it("keeps the stored webhook URL when an empty one is sent, and uses a new one", async () => {
			const { service } = setup(slack, { webhookUrl: "https://hooks.example.com/stored" });

			const kept = await service.mergeWithStored("notif-1", "team-1", { type: "slack", webhookUrl: "" });
			const replaced = await service.mergeWithStored("notif-1", "team-1", { type: "slack", webhookUrl: "https://hooks.example.com/next" });

			expect(kept.webhookUrl).toBe("https://hooks.example.com/stored");
			expect(replaced.webhookUrl).toBe("https://hooks.example.com/next");
		});

		it("keeps the stored topic when an empty one is sent, and uses a new one", async () => {
			const { service } = setup(ntfy, { topic: "stored-topic" });

			const kept = await service.mergeWithStored("notif-1", "team-1", { type: "ntfy", topic: "" });
			const replaced = await service.mergeWithStored("notif-1", "team-1", { type: "ntfy", topic: "next-topic" });

			expect(kept.topic).toBe("stored-topic");
			expect(replaced.topic).toBe("next-topic");
		});

		it("drops the stored token when clearAccessToken is sent", async () => {
			const { service } = setup(ntfy, { topic: "stored-topic", accessToken: "stored-token" });

			const merged = await service.mergeWithStored("notif-1", "team-1", { type: "ntfy", clearAccessToken: true });

			expect(merged.accessToken).toBeUndefined();
			expect(merged.topic).toBe("stored-topic");
			expect(merged).not.toHaveProperty("clearAccessToken");
		});

		it("lets an empty field that is not a secret replace the stored value", async () => {
			const { service } = setup(telegram, { accessToken: "stored-token" });

			const merged = await service.mergeWithStored("notif-1", "team-1", { type: "telegram", telegramThreadId: "" });

			expect(merged.telegramThreadId).toBe("");
		});

		describe("when the server changes", () => {
			const matrix = makeNotification({
				type: "matrix",
				notificationName: "Matrix",
				homeserverUrl: "https://matrix.example.com",
				roomId: "!room:example.com",
				accessTokenSet: true,
			});

			it.each([
				["a matrix homeserver without a token", matrix, { accessToken: "stored" }, { type: "matrix", homeserverUrl: "https://other.example.net" }],
				[
					"a matrix homeserver with an empty token",
					matrix,
					{ accessToken: "stored" },
					{ type: "matrix", homeserverUrl: "https://other.example.net", accessToken: " " },
				],
				["a matrix homeserver to http", matrix, { accessToken: "stored" }, { type: "matrix", homeserverUrl: "http://matrix.example.com" }],
				[
					"a matrix homeserver to another path",
					matrix,
					{ accessToken: "stored" },
					{ type: "matrix", homeserverUrl: "https://matrix.example.com/app" },
				],
				["an ntfy server without a topic", ntfy, { topic: "stored" }, { type: "ntfy", address: "https://other.example.net" }],
				[
					"an ntfy server without a token",
					ntfy,
					{ topic: "stored", accessToken: "stored" },
					{ type: "ntfy", address: "https://other.example.net", topic: "next" },
				],
			] as const)("rejects changing %s", async (_label, stored, credentials, edit) => {
				const { service } = setup(stored, credentials);

				await expect(service.mergeWithStored("notif-1", "team-1", edit)).rejects.toMatchObject({
					definition: notificationErrors.credentialsNeededForNewServer,
				});
			});

			it.each([
				[
					"the credentials are sent again",
					ntfy,
					{ topic: "stored", accessToken: "stored" },
					{ type: "ntfy", address: "https://other.example.net", topic: "next", accessToken: "next" },
				],
				[
					"the token is cleared and the topic sent",
					ntfy,
					{ topic: "stored", accessToken: "stored" },
					{ type: "ntfy", address: "https://other.example.net", topic: "next", clearAccessToken: true },
				],
				[
					"only the path or trailing slash differs",
					matrix,
					{ accessToken: "stored" },
					{ type: "matrix", homeserverUrl: "https://matrix.example.com/" },
				],
				["a telegram chat id changes", telegram, { accessToken: "stored" }, { type: "telegram", address: "-200" }],
			] as const)("accepts it when %s", async (_label, stored, credentials, edit) => {
				const { service } = setup(stored, credentials);

				await expect(service.mergeWithStored("notif-1", "team-1", edit)).resolves.toMatchObject(
					edit.type === "telegram" ? { address: "-200" } : { type: edit.type }
				);
			});
		});

		it("has no credentials when none are stored", async () => {
			const { service } = setup(telegram, null);

			const merged = await service.mergeWithStored("notif-1", "team-1", { type: "telegram" });

			expect(merged.accessToken).toBeUndefined();
			expect(merged.webhookUrl).toBeUndefined();
			expect(merged.topic).toBeUndefined();
		});

		it("keeps only the stored name when the type changes", async () => {
			const { service, notificationsRepository } = setup(telegram, { accessToken: "stored-token" });

			const merged = await service.mergeWithStored("notif-1", "team-1", { type: "slack", webhookUrl: "https://hooks.example.com/next" });

			expect(merged).toEqual({
				type: "slack",
				notificationName: "Telegram",
				webhookUrl: "https://hooks.example.com/next",
				accessToken: undefined,
				topic: undefined,
			});
			expect(notificationsRepository.findCredentialsById).not.toHaveBeenCalled();
		});

		it("uses a sent name when the type changes", async () => {
			const { service } = setup(telegram, { accessToken: "stored-token" });

			const merged = await service.mergeWithStored("notif-1", "team-1", { type: "slack", notificationName: "Renamed" });

			expect(merged.notificationName).toBe("Renamed");
		});

		it("leaves an empty secret out when the type changes", async () => {
			const { service } = setup(telegram, { accessToken: "stored-token" });

			const merged = await service.mergeWithStored("notif-1", "team-1", { type: "slack", webhookUrl: "", accessToken: "  " });

			expect(merged.webhookUrl).toBeUndefined();
			expect(merged.accessToken).toBeUndefined();
		});

		it("passes the repository's not-found error through", async () => {
			const { service, notificationsRepository } = createService();
			const notFound = new Error("Notification not found");
			(notificationsRepository.findById as jest.Mock).mockRejectedValue(notFound);

			await expect(service.mergeWithStored("missing", "team-1", { type: "slack" })).rejects.toBe(notFound);
		});
	});

	describe("findById", () => {
		it("delegates to repository", async () => {
			const notification = makeNotification();
			const { service, notificationsRepository } = createService();
			(notificationsRepository.findById as jest.Mock).mockResolvedValue(notification);

			const result = await service.findById("notif-1", "team-1");
			expect(result).toBe(notification);
		});
	});

	describe("findNotificationsByTeamId", () => {
		it("delegates to repository", async () => {
			const notifications = [makeNotification()];
			const { service, notificationsRepository } = createService();
			(notificationsRepository.findByTeamId as jest.Mock).mockResolvedValue(notifications);

			const result = await service.findNotificationsByTeamId("team-1");
			expect(result).toBe(notifications);
		});
	});

	describe("updateById", () => {
		const updateArgs = (notificationsRepository: ReturnType<typeof createNotificationsRepo>) =>
			(notificationsRepository.updateById as jest.Mock).mock.calls[0] as [string, string, Partial<Notification>, string[]];

		it("delegates to repository", async () => {
			const updated = makeNotification({ address: "new@example.com" });
			const { service, notificationsRepository } = createService();
			(notificationsRepository.updateById as jest.Mock).mockResolvedValue(updated);

			const result = await service.updateById("notif-1", "team-1", { type: "email", notificationName: "Ops", address: "new@example.com" });

			expect(result).toBe(updated);
			const [id, teamId, patch] = updateArgs(notificationsRepository);
			expect([id, teamId]).toEqual(["notif-1", "team-1"]);
			expect(patch).toMatchObject({ type: "email", notificationName: "Ops", address: "new@example.com" });
		});

		it("writes the secret flags worked out from the channel", async () => {
			const { service, notificationsRepository } = createService();

			await service.updateById("notif-1", "team-1", { type: "ntfy", notificationName: "ntfy", address: "https://ntfy.example.com", topic: "t" });

			const [, , patch] = updateArgs(notificationsRepository);
			expect(patch).toMatchObject({ accessTokenSet: false, webhookUrlSet: false, topicSet: true });
		});

		it("unsets the access token when the channel has none", async () => {
			const { service, notificationsRepository } = createService();

			await service.updateById("notif-1", "team-1", { type: "ntfy", notificationName: "ntfy", address: "https://ntfy.example.com", topic: "t" });

			const [, , , unsetFields] = updateArgs(notificationsRepository);
			expect(unsetFields).toContain("accessToken");
			expect(unsetFields).not.toContain("topic");
		});

		it("unsets every field a slack channel does not use, and never its type or name", async () => {
			const { service, notificationsRepository } = createService();

			await service.updateById("notif-1", "team-1", { type: "slack", notificationName: "#alerts", webhookUrl: "https://hooks.example.com/x" });

			const [, , patch, unsetFields] = updateArgs(notificationsRepository);
			expect(unsetFields).toEqual(
				expect.arrayContaining(["address", "accessToken", "topic", "phone", "homeserverUrl", "roomId", "telegramThreadId", "ntfyUsername"])
			);
			expect(unsetFields).not.toContain("type");
			expect(unsetFields).not.toContain("notificationName");
			expect(unsetFields).not.toContain("webhookUrl");
			expect(patch).toMatchObject({ webhookUrlSet: true, accessTokenSet: false, topicSet: false });
		});

		it("never unsets the ids, the flags or the timestamps", async () => {
			const { service, notificationsRepository } = createService();

			await service.updateById("notif-1", "team-1", { type: "email", notificationName: "Ops", address: "a@b.com" });

			const [, , , unsetFields] = updateArgs(notificationsRepository);
			for (const field of ["id", "userId", "teamId", "accessTokenSet", "webhookUrlSet", "topicSet", "createdAt", "updatedAt"]) {
				expect(unsetFields).not.toContain(field);
			}
		});
	});

	describe("deleteById", () => {
		it("deletes notification and removes from monitors", async () => {
			const deleted = makeNotification();
			const { service, notificationsRepository, monitorsRepository } = createService();
			(notificationsRepository.deleteById as jest.Mock).mockResolvedValue(deleted);

			const result = await service.deleteById("notif-1", "team-1");

			expect(result).toBe(deleted);
			expect(monitorsRepository.removeNotificationFromMonitors).toHaveBeenCalledWith("notif-1", "team-1");
		});
	});
});
