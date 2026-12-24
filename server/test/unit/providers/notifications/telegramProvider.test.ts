import { describe, expect, it, jest, beforeEach } from "@jest/globals";
import { createMockLogger } from "../../../helpers/createMockLogger.ts";
import { makeNotification, makeMessage, makeMessageWithThresholds, makeMessageWithIncident } from "../../../helpers/notificationMessage.ts";
import { testNotificationProviderContract } from "../../../helpers/notificationProviderContract.ts";

const mockGotPost = jest.fn().mockResolvedValue({});
class MockHTTPError extends Error {
	response: { body: unknown };
	constructor(body: unknown) {
		super("Request failed with status code 400 (Bad Request)");
		this.response = { body };
	}
}
jest.unstable_mockModule("got", () => ({ default: { post: mockGotPost }, HTTPError: MockHTTPError }));

const { TelegramProvider } = await import("../../../../src/domain/notifications/providers/telegram.ts");

const createProvider = () => {
	const logger = createMockLogger();
	return { provider: new TelegramProvider(logger as any), logger };
};

testNotificationProviderContract("TelegramProvider", {
	create: () => {
		mockGotPost.mockResolvedValue({});
		return createProvider().provider;
	},
	makeNotification: () => makeNotification(),
});

describe("TelegramProvider", () => {
	beforeEach(() => mockGotPost.mockReset().mockResolvedValue({}));

	describe("sendTestAlert", () => {
		it("sends to Telegram API and returns true", async () => {
			expect(await createProvider().provider.sendTestAlert(makeNotification())).toBe(true);
			expect(mockGotPost).toHaveBeenCalledWith(
				expect.stringContaining("api.telegram.org/bottoken-abc/sendMessage"),
				expect.objectContaining({ json: expect.objectContaining({ chat_id: "https://hooks.example.com/webhook" }) })
			);
		});

		it("sends to the forum topic when telegramThreadId is set", async () => {
			await createProvider().provider.sendTestAlert(makeNotification({ telegramThreadId: "42" }));
			expect(mockGotPost.mock.calls[0][1].json.message_thread_id).toBe(42);
		});

		it("omits message_thread_id when telegramThreadId is empty", async () => {
			await createProvider().provider.sendTestAlert(makeNotification({ telegramThreadId: "" }));
			expect(mockGotPost.mock.calls[0][1].json).not.toHaveProperty("message_thread_id");
		});

		it("returns false when address is missing", async () => {
			expect(await createProvider().provider.sendTestAlert(makeNotification({ address: "" }))).toBe(false);
		});

		it("returns false when accessToken is missing", async () => {
			expect(await createProvider().provider.sendTestAlert(makeNotification({ accessToken: undefined }))).toBe(false);
		});

		it("returns false and logs on error", async () => {
			mockGotPost.mockRejectedValue(new Error("fail"));
			const { provider, logger } = createProvider();
			expect(await provider.sendTestAlert(makeNotification())).toBe(false);
			expect(logger.warn).toHaveBeenCalledWith({ err: new Error("fail") }, "Telegram test alert failed");
		});

		it("handles non-Error thrown values in sendTestAlert", async () => {
			mockGotPost.mockRejectedValue("string error");
			const { provider, logger } = createProvider();
			expect(await provider.sendTestAlert(makeNotification())).toBe(false);
			expect(logger.warn).toHaveBeenCalledWith({ err: "string error" }, "Telegram test alert failed");
		});
	});

	describe("sendMessage", () => {
		it("sends HTML-formatted text and returns true", async () => {
			const { provider } = createProvider();
			expect(await provider.sendMessage(makeNotification() as any, makeMessage())).toBe(true);
			const json = mockGotPost.mock.calls[0][1].json;
			expect(json.parse_mode).toBe("HTML");
			expect(json.text).toContain("<b>Monitor Down");
			expect(json).not.toHaveProperty("message_thread_id");
		});

		it("sends to the forum topic when telegramThreadId is set", async () => {
			const { provider } = createProvider();
			await provider.sendMessage(makeNotification({ telegramThreadId: "33439" }) as any, makeMessage());
			expect(mockGotPost.mock.calls[0][1].json).toEqual(
				expect.objectContaining({ chat_id: "https://hooks.example.com/webhook", message_thread_id: 33439 })
			);
		});

		it("returns false when address is missing", async () => {
			expect(await createProvider().provider.sendMessage(makeNotification({ address: "" }) as any, makeMessage())).toBe(false);
		});

		it("returns false when accessToken is missing", async () => {
			expect(await createProvider().provider.sendMessage(makeNotification({ accessToken: undefined }) as any, makeMessage())).toBe(false);
		});

		it("returns false and logs on error", async () => {
			mockGotPost.mockRejectedValue(new Error("fail"));
			const { provider, logger } = createProvider();
			expect(await provider.sendMessage(makeNotification() as any, makeMessage())).toBe(false);
			expect(logger.warn).toHaveBeenCalledWith({ err: new Error("fail") }, "Telegram alert failed");
		});

		it("handles non-Error thrown values in sendMessage", async () => {
			mockGotPost.mockRejectedValue(42);
			const { provider, logger } = createProvider();
			expect(await provider.sendMessage(makeNotification() as any, makeMessage())).toBe(false);
			expect(logger.warn).toHaveBeenCalledWith({ err: 42 }, "Telegram alert failed");
		});

		it("includes thresholds in text", async () => {
			const { provider } = createProvider();
			await provider.sendMessage(makeNotification() as any, makeMessageWithThresholds());
			expect(mockGotPost.mock.calls[0][1].json.text).toContain("CPU");
		});

		it("includes incident link in text", async () => {
			const { provider } = createProvider();
			await provider.sendMessage(makeNotification() as any, makeMessageWithIncident());
			expect(mockGotPost.mock.calls[0][1].json.text).toContain("View Incident");
		});

		it("links the incident to the monitor's incidents page", async () => {
			const { provider } = createProvider();
			await provider.sendMessage(makeNotification() as any, makeMessageWithIncident());
			expect(mockGotPost.mock.calls[0][1].json.text).toContain('<a href="https://app.example.com/incidents/mon-1">View Incident</a>');
		});

		it("omits optional sections when not present", async () => {
			const { provider } = createProvider();
			const msg = makeMessage();
			msg.content.thresholds = undefined;
			msg.content.details = undefined;
			msg.content.incident = undefined;
			await provider.sendMessage(makeNotification() as any, msg);
			const text = mockGotPost.mock.calls[0][1].json.text;
			expect(text).not.toContain("Threshold");
			expect(text).not.toContain("Additional");
			expect(text).not.toContain("View Incident");
		});

		it("escapes HTML in dynamic content so Telegram can parse it (issue #4105)", async () => {
			const { provider } = createProvider();
			const msg = makeMessage();
			msg.monitor.name = "A & B <prod>";
			msg.content.details = ["<!DOCTYPE html><html><head><title>530</title></head></html>"];
			await provider.sendMessage(makeNotification() as any, msg);
			const text = mockGotPost.mock.calls[0][1].json.text as string;
			expect(text).not.toContain("<!DOCTYPE");
			expect(text).toContain("&lt;!DOCTYPE html&gt;&lt;html&gt;");
			expect(text).toContain("A &amp; B &lt;prod&gt;");
			expect(text).toContain("<b>Monitor Details:</b>");
		});

		it("escapes an apostrophe as a numeric entity, which Telegram accepts", async () => {
			const { provider } = createProvider();
			const msg = makeMessage();
			msg.monitor.name = "Bob's API";
			await provider.sendMessage(makeNotification() as any, msg);
			const text = mockGotPost.mock.calls[0][1].json.text as string;
			expect(text).toContain("Bob&#039;s API");
			expect(text).not.toContain("&apos;");
		});

		it("does not cut a character in half when truncating a long value", async () => {
			const { provider } = createProvider();
			const msg = makeMessage();
			msg.content.details = ["x".repeat(499) + "😀" + "y".repeat(50)];
			await provider.sendMessage(makeNotification() as any, msg);
			const text = mockGotPost.mock.calls[0][1].json.text as string;
			expect(text).toContain(`${"x".repeat(499)}😀…`);
			expect(text.isWellFormed()).toBe(true);
		});

		it("truncates very long values and keeps the message within Telegram's limit", async () => {
			const { provider } = createProvider();
			const msg = makeMessageWithIncident();
			msg.content.details = Array.from({ length: 20 }, () => "<p>" + "x".repeat(5000) + "</p>");
			await provider.sendMessage(makeNotification() as any, msg);
			const text = mockGotPost.mock.calls[0][1].json.text as string;
			expect(text.length).toBeLessThanOrEqual(4096);
			expect(text).toContain("View Incident</a>");
			expect(text).not.toMatch(/&[a-z]*$/m);
		});

		it("logs Telegram's error description on HTTP errors", async () => {
			const body = JSON.stringify({ ok: false, error_code: 400, description: "Bad Request: can't parse entities" });
			const err = new MockHTTPError(body);
			mockGotPost.mockRejectedValue(err);
			const { provider, logger } = createProvider();
			expect(await provider.sendMessage(makeNotification() as any, makeMessage())).toBe(false);
			expect(logger.warn).toHaveBeenCalledWith({ err, telegramDescription: "Bad Request: can't parse entities" }, "Telegram alert failed");
		});
	});
});
