import { describe, expect, it } from "@jest/globals";
import { createNotificationBodyValidation } from "@/api/validation/notificationValidation.js";
import { WebhookUrlChannels } from "@/domain/notifications/notification.type.js";

describe("notification validation", () => {
	it("accepts a Rocket.Chat incoming webhook", () => {
		const result = createNotificationBodyValidation.safeParse({
			notificationName: "Rocket.Chat alerts",
			type: "rocket_chat",
			webhookUrl: "https://chat.example.com/hooks/integration-id/token",
		});

		expect(result.success).toBe(true);
	});

	it("accepts a self-hosted Rocket.Chat webhook over HTTP", () => {
		const result = createNotificationBodyValidation.safeParse({
			notificationName: "Local Rocket.Chat alerts",
			type: "rocket_chat",
			webhookUrl: "http://localhost:3000/hooks/integration-id/token",
		});

		expect(result.success).toBe(true);
	});

	it("rejects an invalid Rocket.Chat incoming webhook URL", () => {
		const result = createNotificationBodyValidation.safeParse({
			notificationName: "Rocket.Chat alerts",
			type: "rocket_chat",
			webhookUrl: "not-a-url",
		});

		expect(result.success).toBe(false);
	});

	it.each(["ftp://chat.example.com/hooks/integration-id/token", "mailto:admin@example.com", "data:text/plain,hello", "javascript:alert(1)"])(
		"rejects a Rocket.Chat webhook using an unsupported protocol: %s",
		(webhookUrl) => {
			const result = createNotificationBodyValidation.safeParse({
				notificationName: "Rocket.Chat alerts",
				type: "rocket_chat",
				webhookUrl,
			});

			expect(result.success).toBe(false);
		}
	);

	it("accepts a Mattermost incoming webhook", () => {
		const result = createNotificationBodyValidation.safeParse({
			notificationName: "Mattermost alerts",
			type: "mattermost",
			webhookUrl: "https://mattermost.example.com/hooks/xxx-generatedkey-xxx",
		});

		expect(result.success).toBe(true);
	});

	it("accepts a self-hosted Mattermost webhook over HTTP", () => {
		const result = createNotificationBodyValidation.safeParse({
			notificationName: "Local Mattermost alerts",
			type: "mattermost",
			webhookUrl: "http://localhost:8065/hooks/xxx-generatedkey-xxx",
		});

		expect(result.success).toBe(true);
	});

	it("rejects an invalid Mattermost incoming webhook URL", () => {
		const result = createNotificationBodyValidation.safeParse({
			notificationName: "Mattermost alerts",
			type: "mattermost",
			webhookUrl: "not-a-url",
		});

		expect(result.success).toBe(false);
	});

	it.each(["ftp://mattermost.example.com/hooks/xxx", "mailto:admin@example.com", "data:text/plain,hello", "javascript:alert(1)"])(
		"rejects a Mattermost webhook using an unsupported protocol: %s",
		(webhookUrl) => {
			const result = createNotificationBodyValidation.safeParse({
				notificationName: "Mattermost alerts",
				type: "mattermost",
				webhookUrl,
			});

			expect(result.success).toBe(false);
		}
	);

	describe("Telegram forum topic", () => {
		const parseTelegram = (overrides: Record<string, unknown>) =>
			createNotificationBodyValidation.safeParse({
				notificationName: "Telegram alerts",
				type: "telegram",
				address: "-1001234567890",
				accessToken: "123456:ABC-DEF",
				...overrides,
			});

		it("accepts a channel without a topic", () => {
			expect(parseTelegram({}).success).toBe(true);
		});

		it("accepts an empty topic", () => {
			expect(parseTelegram({ telegramThreadId: "" }).success).toBe(true);
		});

		it("keeps a numeric topic", () => {
			const result = parseTelegram({ telegramThreadId: "42" });
			expect(result.success && result.data).toEqual(expect.objectContaining({ telegramThreadId: "42" }));
		});

		it.each(["abc", "-5", "4.2", " 42"])("rejects a topic that is not a positive number: %s", (telegramThreadId) => {
			expect(parseTelegram({ telegramThreadId }).success).toBe(false);
		});
	});

	describe("ntfy authentication", () => {
		const parseNtfy = (overrides: Record<string, unknown>) =>
			createNotificationBodyValidation.safeParse({
				notificationName: "ntfy alerts",
				type: "ntfy",
				address: "https://ntfy.example.com",
				topic: "checkmate-alerts",
				...overrides,
			});

		const pathsOf = (result: ReturnType<typeof parseNtfy>) => (result.success ? [] : result.error.issues.map((issue) => issue.path.join(".")));

		it("accepts an unauthenticated channel", () => {
			expect(parseNtfy({}).success).toBe(true);
		});

		it("accepts an explicit auth type of none", () => {
			expect(parseNtfy({ ntfyAuthType: "none" }).success).toBe(true);
		});

		it("accepts token auth with an access token", () => {
			expect(parseNtfy({ ntfyAuthType: "token", accessToken: "tk_secret" }).success).toBe(true);
		});

		it("accepts basic auth with a username and password", () => {
			expect(parseNtfy({ ntfyAuthType: "basic", ntfyUsername: "alice", accessToken: "s3cret" }).success).toBe(true);
		});

		it("rejects an unknown auth type", () => {
			expect(parseNtfy({ ntfyAuthType: "oauth" }).success).toBe(false);
		});

		it("rejects token auth without an access token", () => {
			expect(pathsOf(parseNtfy({ ntfyAuthType: "token" }))).toContain("accessToken");
		});

		it("rejects token auth carrying a username", () => {
			expect(pathsOf(parseNtfy({ ntfyAuthType: "token", accessToken: "tk_secret", ntfyUsername: "alice" }))).toContain("ntfyUsername");
		});

		it("rejects basic auth without a username", () => {
			expect(pathsOf(parseNtfy({ ntfyAuthType: "basic", accessToken: "s3cret" }))).toContain("ntfyUsername");
		});

		it("rejects basic auth without a password", () => {
			expect(pathsOf(parseNtfy({ ntfyAuthType: "basic", ntfyUsername: "alice" }))).toContain("accessToken");
		});

		it("reports both fields when basic auth is entirely empty", () => {
			expect(pathsOf(parseNtfy({ ntfyAuthType: "basic" }))).toEqual(expect.arrayContaining(["ntfyUsername", "accessToken"]));
		});

		// Credentials with auth off would be stored but never sent, which reads as protected
		// while posting anonymously.
		it("rejects credentials supplied without an auth type", () => {
			expect(pathsOf(parseNtfy({ accessToken: "tk_secret" }))).toContain("accessToken");
			expect(pathsOf(parseNtfy({ ntfyUsername: "alice" }))).toContain("ntfyUsername");
		});

		it("still requires a topic and a valid server URL", () => {
			expect(parseNtfy({ topic: "" }).success).toBe(false);
			expect(parseNtfy({ address: "not-a-url" }).success).toBe(false);
		});
	});

	describe("webhook URL channels", () => {
		const url = "https://hooks.example.com/services/T000/B000";

		it.each(WebhookUrlChannels)("accepts a %s channel with a webhookUrl", (type) => {
			const result = createNotificationBodyValidation.safeParse({ notificationName: "Alerts", type, webhookUrl: url });

			expect(result.success).toBe(true);
			expect(result.data).toEqual({ notificationName: "Alerts", type, webhookUrl: url });
		});

		it.each(WebhookUrlChannels)("rejects a %s channel that sends its URL as address", (type) => {
			const result = createNotificationBodyValidation.safeParse({ notificationName: "Alerts", type, address: url });

			expect(result.success).toBe(false);
		});

		it.each(WebhookUrlChannels)("rejects a %s channel whose webhookUrl is not a URL", (type) => {
			const result = createNotificationBodyValidation.safeParse({ notificationName: "Alerts", type, webhookUrl: "not-a-url" });

			expect(result.success).toBe(false);
		});

		it.each(WebhookUrlChannels)("drops fields a %s channel does not use", (type) => {
			const result = createNotificationBodyValidation.safeParse({
				notificationName: "Alerts",
				type,
				webhookUrl: url,
				address: "",
				accessToken: "",
				homeserverUrl: "",
				roomId: "",
			});

			expect(result.data).toEqual({ notificationName: "Alerts", type, webhookUrl: url });
		});
	});

	describe("PagerDuty", () => {
		it("takes the integration key as accessToken", () => {
			const result = createNotificationBodyValidation.safeParse({ notificationName: "On call", type: "pager_duty", accessToken: "R01KEY" });

			expect(result.data).toEqual({ notificationName: "On call", type: "pager_duty", accessToken: "R01KEY" });
		});

		it.each([
			["sent as address", { address: "R01KEY" }],
			["missing", {}],
			["empty", { accessToken: "" }],
		])("rejects an integration key that is %s", (_label, fields) => {
			const result = createNotificationBodyValidation.safeParse({ notificationName: "On call", type: "pager_duty", ...fields });

			expect(result.success).toBe(false);
		});
	});

	describe("channels that keep address", () => {
		it.each([
			["email", { address: "alerts@example.com" }],
			["telegram", { address: "-1001234567890", accessToken: "123456:ABC-DEF" }],
			["pushover", { address: "u1234567890abcdef", accessToken: "a1234567890abcdef" }],
			["signalgrid", { address: "ops-channel", accessToken: "client-key" }],
			["ntfy", { address: "https://ntfy.example.com", topic: "alerts" }],
		])("accepts a %s channel with its address", (type, fields) => {
			const result = createNotificationBodyValidation.safeParse({ notificationName: "Alerts", type, ...fields });

			expect(result.success).toBe(true);
			expect(result.data).toMatchObject({ address: fields.address });
		});

		it("drops an access token sent with an email channel", () => {
			const result = createNotificationBodyValidation.safeParse({
				notificationName: "Alerts",
				type: "email",
				address: "alerts@example.com",
				accessToken: "",
			});

			expect(result.data).toEqual({ notificationName: "Alerts", type: "email", address: "alerts@example.com" });
		});
	});
});
