import { describe, expect, it } from "@jest/globals";
import {
	createNotificationBodyValidation,
	editNotificationBodyValidation,
	notificationChannelValidation,
	testNotificationBodyValidation,
} from "@/api/validation/notificationValidation.js";
import { NotificationChannels, WebhookUrlChannels } from "@/domain/notifications/notification.type.js";

describe("notification validation", () => {
	it("accepts a Rocket.Chat incoming webhook", () => {
		const result = notificationChannelValidation.safeParse({
			notificationName: "Rocket.Chat alerts",
			type: "rocket_chat",
			webhookUrl: "https://chat.example.com/hooks/integration-id/token",
		});

		expect(result.success).toBe(true);
	});

	it("accepts a self-hosted Rocket.Chat webhook over HTTP", () => {
		const result = notificationChannelValidation.safeParse({
			notificationName: "Local Rocket.Chat alerts",
			type: "rocket_chat",
			webhookUrl: "http://localhost:3000/hooks/integration-id/token",
		});

		expect(result.success).toBe(true);
	});

	it("rejects an invalid Rocket.Chat incoming webhook URL", () => {
		const result = notificationChannelValidation.safeParse({
			notificationName: "Rocket.Chat alerts",
			type: "rocket_chat",
			webhookUrl: "not-a-url",
		});

		expect(result.success).toBe(false);
	});

	it.each(["ftp://chat.example.com/hooks/integration-id/token", "mailto:admin@example.com", "data:text/plain,hello", "javascript:alert(1)"])(
		"rejects a Rocket.Chat webhook using an unsupported protocol: %s",
		(webhookUrl) => {
			const result = notificationChannelValidation.safeParse({
				notificationName: "Rocket.Chat alerts",
				type: "rocket_chat",
				webhookUrl,
			});

			expect(result.success).toBe(false);
		}
	);

	it("accepts a Mattermost incoming webhook", () => {
		const result = notificationChannelValidation.safeParse({
			notificationName: "Mattermost alerts",
			type: "mattermost",
			webhookUrl: "https://mattermost.example.com/hooks/xxx-generatedkey-xxx",
		});

		expect(result.success).toBe(true);
	});

	it("accepts a self-hosted Mattermost webhook over HTTP", () => {
		const result = notificationChannelValidation.safeParse({
			notificationName: "Local Mattermost alerts",
			type: "mattermost",
			webhookUrl: "http://localhost:8065/hooks/xxx-generatedkey-xxx",
		});

		expect(result.success).toBe(true);
	});

	it("rejects an invalid Mattermost incoming webhook URL", () => {
		const result = notificationChannelValidation.safeParse({
			notificationName: "Mattermost alerts",
			type: "mattermost",
			webhookUrl: "not-a-url",
		});

		expect(result.success).toBe(false);
	});

	it.each(["ftp://mattermost.example.com/hooks/xxx", "mailto:admin@example.com", "data:text/plain,hello", "javascript:alert(1)"])(
		"rejects a Mattermost webhook using an unsupported protocol: %s",
		(webhookUrl) => {
			const result = notificationChannelValidation.safeParse({
				notificationName: "Mattermost alerts",
				type: "mattermost",
				webhookUrl,
			});

			expect(result.success).toBe(false);
		}
	);

	describe("Telegram forum topic", () => {
		const parseTelegram = (overrides: Record<string, unknown>) =>
			notificationChannelValidation.safeParse({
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
			notificationChannelValidation.safeParse({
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
			const result = notificationChannelValidation.safeParse({ notificationName: "Alerts", type, webhookUrl: url });

			expect(result.success).toBe(true);
			expect(result.data).toEqual({ notificationName: "Alerts", type, webhookUrl: url });
		});

		it.each(WebhookUrlChannels)("rejects a %s channel that sends its URL as address", (type) => {
			const result = notificationChannelValidation.safeParse({ notificationName: "Alerts", type, address: url });

			expect(result.success).toBe(false);
		});

		it.each(WebhookUrlChannels)("rejects a %s channel whose webhookUrl is not a URL", (type) => {
			const result = notificationChannelValidation.safeParse({ notificationName: "Alerts", type, webhookUrl: "not-a-url" });

			expect(result.success).toBe(false);
		});

		it.each(WebhookUrlChannels)("drops fields a %s channel does not use", (type) => {
			const result = notificationChannelValidation.safeParse({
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
			const result = notificationChannelValidation.safeParse({ notificationName: "On call", type: "pager_duty", accessToken: "R01KEY" });

			expect(result.data).toEqual({ notificationName: "On call", type: "pager_duty", accessToken: "R01KEY" });
		});

		it.each([
			["sent as address", { address: "R01KEY" }],
			["missing", {}],
			["empty", { accessToken: "" }],
		])("rejects an integration key that is %s", (_label, fields) => {
			const result = notificationChannelValidation.safeParse({ notificationName: "On call", type: "pager_duty", ...fields });

			expect(result.success).toBe(false);
		});
	});

	describe("TeamPager", () => {
		const url = "https://hooks.teampager.io/webhooks/org-1?scheduleId=board-1";

		it("takes the webhook URL and the secret", () => {
			const result = notificationChannelValidation.safeParse({
				notificationName: "On call",
				type: "teampager",
				webhookUrl: url,
				accessToken: "secret",
			});

			expect(result.data).toEqual({ notificationName: "On call", type: "teampager", webhookUrl: url, accessToken: "secret" });
		});

		it.each([
			["a plain http URL", { webhookUrl: "http://hooks.teampager.io/webhooks/org-1", accessToken: "secret" }],
			["no URL", { accessToken: "secret" }],
			["no secret", { webhookUrl: url }],
			["an empty secret", { webhookUrl: url, accessToken: "" }],
		])("rejects %s", (_label, fields) => {
			const result = notificationChannelValidation.safeParse({ notificationName: "On call", type: "teampager", ...fields });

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
			const result = notificationChannelValidation.safeParse({ notificationName: "Alerts", type, ...fields });

			expect(result.success).toBe(true);
			expect(result.data).toMatchObject({ address: fields.address });
		});

		it("drops an access token sent with an email channel", () => {
			const result = notificationChannelValidation.safeParse({
				notificationName: "Alerts",
				type: "email",
				address: "alerts@example.com",
				accessToken: "",
			});

			expect(result.data).toEqual({ notificationName: "Alerts", type: "email", address: "alerts@example.com" });
		});
	});

	describe.each([
		["editNotificationBodyValidation", editNotificationBodyValidation],
		["testNotificationBodyValidation", testNotificationBodyValidation],
	])("%s", (_name, schema) => {
		it("accepts type alone", () => {
			expect(schema.parse({ type: "slack" })).toEqual({ type: "slack" });
		});

		it("rejects a body with no type", () => {
			const result = schema.safeParse({ notificationName: "Renamed" });

			expect(result.success).toBe(false);
			expect(result.error?.issues[0]?.path).toEqual(["type"]);
		});

		it("rejects a type that is not a channel", () => {
			expect(schema.safeParse({ type: "carrier_pigeon" }).success).toBe(false);
		});

		it("accepts an empty string for each secret", () => {
			const body = { type: "ntfy", accessToken: "", webhookUrl: "", topic: "" };

			expect(schema.parse(body)).toEqual(body);
		});

		it("accepts a channel's fields without the ones its type requires", () => {
			expect(schema.safeParse({ type: "telegram", notificationName: "Renamed" }).success).toBe(true);
			expect(schema.safeParse({ type: "telegram", address: "-100", telegramThreadId: "" }).success).toBe(true);
		});

		it("accepts clearAccessToken alone, and with an empty token", () => {
			expect(schema.safeParse({ type: "ntfy", clearAccessToken: true }).success).toBe(true);
			expect(schema.safeParse({ type: "ntfy", accessToken: "  ", clearAccessToken: true }).success).toBe(true);
		});

		it("rejects accessToken sent with clearAccessToken", () => {
			const result = schema.safeParse({ type: "ntfy", accessToken: "next-token", clearAccessToken: true });

			expect(result.success).toBe(false);
			expect(result.error?.issues).toEqual([
				expect.objectContaining({ path: ["clearAccessToken"], message: "Send accessToken or clearAccessToken, not both" }),
			]);
		});

		it("rejects an ntfyAuthType outside the tuple", () => {
			expect(schema.safeParse({ type: "ntfy", ntfyAuthType: "oauth" }).success).toBe(false);
		});

		it("drops a field it does not know, and the stored flags", () => {
			const parsed = schema.parse({ type: "slack", teamId: "other-team", userId: "u", webhookUrlSet: true, accessTokenSet: true, topicSet: true });

			expect(parsed).toEqual({ type: "slack" });
		});

		it("is one object schema, not a union", () => {
			expect(Object.keys(schema.shape)).toEqual(expect.arrayContaining(["type", "notificationName", "accessToken", "webhookUrl", "topic"]));
			expect(Object.keys(schema.shape)).toContain("clearAccessToken");
		});
	});

	describe("editNotificationBodyValidation id", () => {
		it("does not take an id", () => {
			expect(editNotificationBodyValidation.parse({ type: "slack", id: "abc" })).toEqual({ type: "slack" });
		});
	});

	describe("testNotificationBodyValidation id", () => {
		it("accepts an id", () => {
			expect(testNotificationBodyValidation.parse({ type: "slack", id: "abc" })).toEqual({ type: "slack", id: "abc" });
		});

		it("rejects an empty id", () => {
			const result = testNotificationBodyValidation.safeParse({ type: "slack", id: "" });

			expect(result.success).toBe(false);
			expect(result.error?.issues[0]?.path).toEqual(["id"]);
		});

		it("accepts a whole channel with no id", () => {
			const body = { type: "telegram", notificationName: "Telegram", address: "-100", accessToken: "bot-token" };

			expect(testNotificationBodyValidation.parse(body)).toEqual(body);
		});
	});

	describe("Matrix", () => {
		const matrix = {
			notificationName: "Matrix",
			type: "matrix",
			homeserverUrl: "https://matrix.example.com",
			roomId: "!room:example.com",
			accessToken: "syt_token",
		};

		it("accepts a matrix channel", () => {
			expect(notificationChannelValidation.parse(matrix)).toEqual(matrix);
		});

		it("drops an address sent with a matrix channel", () => {
			expect(notificationChannelValidation.parse({ ...matrix, address: "stray" })).toEqual(matrix);
		});

		it.each(["homeserverUrl", "roomId", "accessToken"])("rejects a matrix channel with no %s", (field) => {
			const { [field]: _removed, ...rest } = matrix as Record<string, string>;

			expect(notificationChannelValidation.safeParse(rest).success).toBe(false);
		});
	});

	describe("createNotificationBodyValidation", () => {
		it("requires type and notificationName and nothing else", () => {
			expect(createNotificationBodyValidation.parse({ type: "telegram", notificationName: "Telegram" })).toEqual({
				type: "telegram",
				notificationName: "Telegram",
			});
		});

		it.each([
			["type", { notificationName: "Telegram" }],
			["notificationName", { type: "telegram" }],
		])("rejects a body with no %s", (field, body) => {
			const result = createNotificationBodyValidation.safeParse(body);

			expect(result.success).toBe(false);
			expect(result.error?.issues[0]?.path).toEqual([field]);
		});

		it("rejects a type that is not a channel", () => {
			expect(createNotificationBodyValidation.safeParse({ type: "carrier_pigeon", notificationName: "x" }).success).toBe(false);
		});

		it("accepts any channel field, whatever the type", () => {
			const body = { type: "slack", notificationName: "#alerts", webhookUrl: "https://hooks.example.com/x", address: "stray", topic: "stray" };

			expect(createNotificationBodyValidation.parse(body)).toEqual(body);
		});

		it("drops a field it does not know, and the stored flags", () => {
			const parsed = createNotificationBodyValidation.parse({ type: "slack", notificationName: "x", teamId: "t", webhookUrlSet: true });

			expect(parsed).toEqual({ type: "slack", notificationName: "x" });
		});

		it("is one object schema, not a union", () => {
			expect(Object.keys(createNotificationBodyValidation.shape)).toEqual(
				expect.arrayContaining(["type", "notificationName", "address", "webhookUrl", "accessToken", "topic"])
			);
			expect(Object.keys(createNotificationBodyValidation.shape)).not.toContain("clearAccessToken");
		});

		it("leaves the per-type rules to the channel validation", () => {
			const body = createNotificationBodyValidation.parse({ type: "telegram", notificationName: "Telegram", address: "-100" });

			expect(notificationChannelValidation.safeParse(body).success).toBe(false);
			expect(notificationChannelValidation.safeParse({ ...body, accessToken: "bot-token" }).success).toBe(true);
		});
	});

	describe("the generated description of what each type needs", () => {
		const description = createNotificationBodyValidation.shape.type.description ?? "";

		it("names every channel type", () => {
			for (const type of NotificationChannels) {
				expect(description).toContain(`${type} needs `);
			}
		});

		it("has a variant in the channel validation for every channel type", () => {
			const variants = notificationChannelValidation.options.map((option) => option.shape.type.value);

			expect([...variants].sort()).toEqual([...NotificationChannels].sort());
		});

		it("lists a type's required fields, with a field's own description in brackets", () => {
			expect(description).toContain("telegram needs address (the chat id), accessToken (the bot token) and may take telegramThreadId");
		});

		it("offers matrix no address", () => {
			const clause = description.split("; ").find((part) => part.startsWith("matrix needs ")) ?? "";

			expect(clause).toContain("homeserverUrl");
			expect(clause).not.toContain("address");
			expect(clause).not.toContain("may take");
		});

		it("lists a field with no description by name alone", () => {
			expect(description).toContain("slack needs webhookUrl;");
		});

		it("lists optional fields after the required ones", () => {
			expect(description).toMatch(/ntfy needs address \(the server URL\), topic and may take ntfyAuthType, ntfyUsername/);
		});

		it("never lists type or notificationName as a field", () => {
			expect(description).not.toMatch(/needs [^;]*\bnotificationName\b/);
			expect(description).not.toMatch(/needs type\b/);
		});

		it("is on type in the create, edit and test bodies", () => {
			expect(editNotificationBodyValidation.shape.type.description).toBe(description);
			expect(testNotificationBodyValidation.shape.type.description).toBe(description);
			expect(description.length).toBeGreaterThan(0);
		});

		it("follows the rules: every field it says a type needs is refused when missing", () => {
			for (const option of notificationChannelValidation.options) {
				const type = option.shape.type.value;
				const clause = description.split("; ").find((part) => part.includes(`${type} needs `)) ?? "";
				const needed = (clause.split(" needs ")[1] ?? "").split(" and may take ")[0] ?? "";
				const fields = needed
					.replace(/ \([^)]*\)/g, "")
					.replace(/\.$/, "")
					.split(", ");
				for (const field of fields) {
					expect(Object.keys(option.shape)).toContain(field);
					expect(option.shape[field as keyof typeof option.shape].safeParse(undefined).success).toBe(false);
				}
			}
		});
	});
});
