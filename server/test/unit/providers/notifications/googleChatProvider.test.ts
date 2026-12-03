import { describe, expect, it, jest } from "@jest/globals";
import type { NotificationSeverity } from "../../../../src/domain/notifications/notification.type.ts";
import { createMockLogger } from "../../../helpers/createMockLogger.ts";
import { makeMessage, makeMessageWithIncident, makeMessageWithThresholds, makeNotification } from "../../../helpers/notificationMessage.ts";
import { testNotificationProviderContract } from "../../../helpers/notificationProviderContract.ts";

const mockGotPost = jest.fn().mockResolvedValue({});
jest.unstable_mockModule("got", () => ({ default: { post: mockGotPost } }));

const { GoogleChatProvider } = await import("../../../../src/domain/notifications/providers/googleChat.ts");

const WEBHOOK = "https://chat.googleapis.com/v1/spaces/AAAA/messages?key=k&token=t";

const createProvider = () => {
	const logger = createMockLogger();
	const provider = new GoogleChatProvider(logger as any);
	return { provider, logger };
};

const sentPayload = () => mockGotPost.mock.calls[0][1].json;
const sentCard = () => sentPayload().cardsV2[0].card;
const allWidgets = () => sentCard().sections.flatMap((section: { widgets: unknown[] }) => section.widgets);
const buttons = () => allWidgets().find((w: Record<string, unknown>) => "buttonList" in w)?.buttonList.buttons ?? [];
const row = (label: string) => sentCard().sections[0].widgets.find((w: any) => w.decoratedText?.topLabel === label)?.decoratedText.text;
const topLabels = () =>
	sentCard()
		.sections[0].widgets.map((w: any) => w.decoratedText?.topLabel)
		.filter(Boolean);

testNotificationProviderContract("GoogleChatProvider", {
	create: () => {
		mockGotPost.mockResolvedValue({});
		return createProvider().provider;
	},
	makeNotification: () => makeNotification({ type: "google_chat", address: WEBHOOK }),
});

describe("GoogleChatProvider", () => {
	beforeEach(() => mockGotPost.mockReset().mockResolvedValue({}));

	describe("sendTestAlert", () => {
		it("posts a test card to the webhook", async () => {
			const { provider } = createProvider();

			const result = await provider.sendTestAlert(makeNotification({ type: "google_chat", address: WEBHOOK }));

			expect(result).toBe(true);
			expect(mockGotPost).toHaveBeenCalledWith(
				WEBHOOK,
				expect.objectContaining({
					json: {
						fallbackText: "This is a test notification from Checkmate",
						cardsV2: [
							{
								cardId: "checkmate-notification",
								card: {
									header: { title: "Checkmate test notification" },
									sections: [{ widgets: [{ textParagraph: { text: "This is a test notification from Checkmate" } }] }],
								},
							},
						],
					},
					timeout: { request: 30000 },
					retry: { limit: 0 },
				})
			);
		});

		it("returns false without posting when the webhook URL is missing", async () => {
			const { provider } = createProvider();

			const result = await provider.sendTestAlert(makeNotification({ type: "google_chat", address: "" }));

			expect(result).toBe(false);
			expect(mockGotPost).not.toHaveBeenCalled();
		});

		it("returns false and logs when delivery fails", async () => {
			mockGotPost.mockRejectedValue(new Error("network failure"));
			const { provider, logger } = createProvider();

			const result = await provider.sendTestAlert(makeNotification({ type: "google_chat", address: WEBHOOK }));

			expect(result).toBe(false);
			expect(logger.warn).toHaveBeenCalledWith({ err: new Error("network failure") }, "Google Chat test alert failed");
			expect(logger.child).toHaveBeenCalledWith({ service: "GoogleChatProvider" });
		});
	});

	describe("sendMessage", () => {
		it("posts a card with the monitor details", async () => {
			const { provider } = createProvider();

			const result = await provider.sendMessage(makeNotification({ type: "google_chat", address: WEBHOOK }), makeMessage());

			expect(result).toBe(true);
			expect(mockGotPost).toHaveBeenCalledWith(WEBHOOK, expect.objectContaining({ timeout: { request: 30000 }, retry: { limit: 0 } }));
			expect(sentPayload()).not.toHaveProperty("text");
			expect(sentPayload().fallbackText).toBe("Monitor Down: Test Monitor");
			expect(sentPayload().cardsV2[0].cardId).toBe("checkmate-notification");
			expect(sentCard().header).toEqual({ title: "Monitor Down: Test Monitor" });
			expect(sentCard().sections[0].widgets).toEqual([
				{ textParagraph: { text: 'Monitor "Test Monitor" is currently down.' } },
				{ decoratedText: { topLabel: "Monitor", text: "Test Monitor" } },
				{ decoratedText: { topLabel: "Status", text: '<font color="#FF0000"><b>down</b></font>' } },
				{ decoratedText: { topLabel: "Type", text: "http" } },
				{ decoratedText: { topLabel: "URL", text: "https://example.com", wrapText: true } },
			]);
			expect(sentCard().sections[1]).toEqual({
				header: "Details",
				widgets: [{ textParagraph: { text: "• URL: https://example.com<br>• Status: Down" } }],
			});
			expect(allWidgets()).toContainEqual({ textParagraph: { text: '<font color="#808080">Checkmate | Wed, 01 Jan 2025 00:00:00 GMT</font>' } });
		});

		it.each([[""], ["   "]])("omits the URL row when the monitor URL is %j (heartbeat monitors)", async (url) => {
			const { provider } = createProvider();

			await provider.sendMessage(
				makeNotification({ type: "google_chat", address: WEBHOOK }),
				makeMessage({ monitor: { id: "mon-1", name: "Cron job", url, type: "heartbeat", status: "down" } })
			);

			expect(topLabels()).toEqual(["Monitor", "Status", "Type"]);
		});

		it("links to the monitor page", async () => {
			const { provider } = createProvider();

			await provider.sendMessage(makeNotification({ type: "google_chat", address: WEBHOOK }), makeMessage());

			expect(buttons()).toEqual([{ text: "Open monitor", onClick: { openLink: { url: "https://app.example.com/uptime/mon-1" } } }]);
		});

		it("adds an incident button when the message has an incident", async () => {
			const { provider } = createProvider();

			await provider.sendMessage(makeNotification({ type: "google_chat", address: WEBHOOK }), makeMessageWithIncident());

			expect(buttons()).toContainEqual({ text: "View incident", onClick: { openLink: { url: "https://app.example.com/incidents/inc-1" } } });
		});

		it.each([["Host not defined"], [""], ["   "]])("omits the buttons when clientHost is %j and there is no incident", async (clientHost) => {
			const { provider } = createProvider();

			await provider.sendMessage(makeNotification({ type: "google_chat", address: WEBHOOK }), makeMessage({ clientHost }));

			expect(buttons()).toEqual([]);
		});

		it("omits the monitor button for a message whose type has no details page", async () => {
			const { provider } = createProvider();

			await provider.sendMessage(
				makeNotification({ type: "google_chat", address: WEBHOOK }),
				makeMessage({ monitor: { id: "system", name: "System", type: "system", status: "up", url: "https://app.example.com" } })
			);

			expect(buttons()).toEqual([]);
		});

		it("lists threshold breaches in their own section", async () => {
			const { provider } = createProvider();

			await provider.sendMessage(makeNotification({ type: "google_chat", address: WEBHOOK }), makeMessageWithThresholds());

			expect(sentCard().sections[1]).toEqual({
				header: "Threshold breaches",
				widgets: [
					{ decoratedText: { topLabel: "CPU", text: "90.0% (threshold: 80%)" } },
					{ decoratedText: { topLabel: "MEMORY", text: "85.0% (threshold: 70%)" } },
				],
			});
		});

		it.each([
			["critical", "#FF0000"],
			["warning", "#FFA500"],
			["success", "#00AA00"],
			["info", "#0000FF"],
			["unknown", "#808080"],
		])("colours the status for %s severity with %s", async (severity, color) => {
			const { provider } = createProvider();

			await provider.sendMessage(
				makeNotification({ type: "google_chat", address: WEBHOOK }),
				makeMessage({ severity: severity as NotificationSeverity })
			);

			expect(row("Status")).toContain(`color="${color}"`);
		});

		it("escapes HTML in card text built from monitor data", async () => {
			const { provider } = createProvider();
			const base = makeMessageWithThresholds();

			await provider.sendMessage(
				makeNotification({ type: "google_chat", address: WEBHOOK }),
				makeMessage({
					monitor: { id: "mon-1", name: "<b>x</b> & co", url: "https://e.com/?a=1&b=<2>", type: "http", status: "<down>" },
					content: {
						...base.content,
						title: "Monitor Down: <b>x</b> & co",
						summary: "<b>x</b> & co is down",
						details: ["<script>"],
						thresholds: [{ metric: "cpu", currentValue: 90, threshold: 80, unit: "<%>", formattedValue: "90 & up" }],
					},
				})
			);

			expect(sentCard().sections[0].widgets[0].textParagraph.text).toBe("&lt;b&gt;x&lt;/b&gt; &amp; co is down");
			expect(row("Monitor")).toBe("&lt;b&gt;x&lt;/b&gt; &amp; co");
			expect(row("Status")).toBe('<font color="#FF0000"><b>&lt;down&gt;</b></font>');
			expect(row("URL")).toBe("https://e.com/?a=1&amp;b=&lt;2&gt;");
			expect(sentCard().sections[1].widgets[0].decoratedText.text).toBe("90 &amp; up (threshold: 80&lt;%&gt;)");
			expect(sentCard().sections[2].widgets[0].textParagraph.text).toBe("• &lt;script&gt;");
		});

		it("sends the title unescaped in the plain-text header and fallbackText", async () => {
			const { provider } = createProvider();

			await provider.sendMessage(
				makeNotification({ type: "google_chat", address: WEBHOOK }),
				makeMessage({ content: { ...makeMessage().content, title: "Monitor Down: A & B" } })
			);

			expect(sentCard().header.title).toBe("Monitor Down: A & B");
			expect(sentPayload().fallbackText).toBe("Monitor Down: A & B");
		});

		it("returns false without posting when the webhook URL is missing", async () => {
			const { provider } = createProvider();

			const result = await provider.sendMessage(makeNotification({ type: "google_chat", address: "" }), makeMessage());

			expect(result).toBe(false);
			expect(mockGotPost).not.toHaveBeenCalled();
		});

		it("returns false and logs when delivery fails", async () => {
			mockGotPost.mockRejectedValue(new Error("network failure"));
			const { provider, logger } = createProvider();

			const result = await provider.sendMessage(makeNotification({ type: "google_chat", address: WEBHOOK }), makeMessage());

			expect(result).toBe(false);
			expect(logger.warn).toHaveBeenCalledWith({ err: new Error("network failure") }, "Google Chat notification failed");
		});
	});
});
