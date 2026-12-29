import { describe, expect, it, jest, beforeEach } from "@jest/globals";
import { createMockLogger } from "../../../helpers/createMockLogger.ts";
import { makeNotification, makeMessage, makeMessageWithThresholds, makeMessageWithIncident } from "../../../helpers/notificationMessage.ts";
import { testNotificationProviderContract } from "../../../helpers/notificationProviderContract.ts";

const mockGotPost = jest.fn().mockResolvedValue({});
jest.unstable_mockModule("got", () => ({ default: { post: mockGotPost } }));

const { PushoverProvider } = await import("../../../../src/domain/notifications/providers/pushover.ts");

const createProvider = () => {
	const logger = createMockLogger();
	return { provider: new PushoverProvider(logger as any), logger };
};

testNotificationProviderContract("PushoverProvider", {
	create: () => {
		mockGotPost.mockResolvedValue({});
		return createProvider().provider;
	},
	makeNotification: () => makeNotification(),
});

describe("PushoverProvider", () => {
	beforeEach(() => mockGotPost.mockReset().mockResolvedValue({}));

	describe("sendTestAlert", () => {
		it("sends to Pushover API and returns true", async () => {
			expect(await createProvider().provider.sendTestAlert(makeNotification())).toBe(true);
			expect(mockGotPost).toHaveBeenCalledWith(
				"https://api.pushover.net/1/messages.json",
				expect.objectContaining({ form: expect.objectContaining({ token: "token-abc", user: "https://hooks.example.com/webhook" }) })
			);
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
			expect(logger.warn).toHaveBeenCalledWith({ err: new Error("fail") }, "Pushover test alert failed");
		});

		it("handles non-Error thrown values in sendTestAlert", async () => {
			mockGotPost.mockRejectedValue("string error");
			const { provider, logger } = createProvider();
			expect(await provider.sendTestAlert(makeNotification())).toBe(false);
			expect(logger.warn).toHaveBeenCalledWith({ err: "string error" }, "Pushover test alert failed");
		});
	});

	describe("sendMessage", () => {
		it("sends plain text message and returns true", async () => {
			const { provider } = createProvider();
			expect(await provider.sendMessage(makeNotification() as any, makeMessage())).toBe(true);
			const form = mockGotPost.mock.calls[0][1].form;
			expect(form.message).toContain("Monitor Details:");
			expect(form.title).toBeDefined();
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
			expect(logger.warn).toHaveBeenCalledWith({ err: new Error("fail") }, "Pushover alert failed");
		});

		it("handles non-Error thrown values in sendMessage", async () => {
			mockGotPost.mockRejectedValue(42);
			const { provider, logger } = createProvider();
			expect(await provider.sendMessage(makeNotification() as any, makeMessage())).toBe(false);
			expect(logger.warn).toHaveBeenCalledWith({ err: 42 }, "Pushover alert failed");
		});

		it("includes thresholds in text", async () => {
			const { provider } = createProvider();
			await provider.sendMessage(makeNotification() as any, makeMessageWithThresholds());
			expect(mockGotPost.mock.calls[0][1].form.message).toContain("CPU");
		});

		it("includes incident link in text", async () => {
			const { provider } = createProvider();
			await provider.sendMessage(makeNotification() as any, makeMessageWithIncident());
			expect(mockGotPost.mock.calls[0][1].form.message).toContain("View Incident");
		});

		it("links the incident to the monitor's incidents page", async () => {
			const { provider } = createProvider();
			await provider.sendMessage(makeNotification() as any, makeMessageWithIncident());
			expect(mockGotPost.mock.calls[0][1].form.message).toContain("View Incident: https://app.example.com/incidents/mon-1");
		});

		it("omits optional sections when not present", async () => {
			const { provider } = createProvider();
			const msg = makeMessage();
			msg.content.thresholds = undefined;
			msg.content.details = undefined;
			msg.content.incident = undefined;
			await provider.sendMessage(makeNotification() as any, msg);
			const text = mockGotPost.mock.calls[0][1].form.message;
			expect(text).not.toContain("Threshold");
			expect(text).not.toContain("Additional");
			expect(text).not.toContain("View Incident");
		});

		it("keeps the title and message within the limits of Pushover", async () => {
			const { provider } = createProvider();
			const msg = makeMessage();
			msg.content.title = "t".repeat(400);
			msg.content.details = Array.from({ length: 300 }, (_, i) => `Container service-${i} is stopped`);
			await provider.sendMessage(makeNotification() as any, msg);
			const { title, message } = mockGotPost.mock.calls[0][1].form;
			expect(title).toHaveLength(250);
			expect(title.endsWith("t…")).toBe(true);
			expect(message).toHaveLength(1024);
			expect(message).toContain("Container service-0 is stopped");
			expect(message.endsWith("…")).toBe(true);
		});

		it("keeps the incident link when the message is shortened", async () => {
			const { provider } = createProvider();
			const msg = makeMessageWithIncident();
			msg.content.details = Array.from({ length: 300 }, (_, i) => `Container service-${i} is stopped`);
			await provider.sendMessage(makeNotification() as any, msg);
			const { message } = mockGotPost.mock.calls[0][1].form;
			expect(message).toHaveLength(1024);
			expect(message.endsWith("…\n\nView Incident: https://app.example.com/incidents/mon-1")).toBe(true);
		});

		it("sends a message that fits unchanged", async () => {
			const { provider } = createProvider();
			const msg = makeMessageWithIncident();
			msg.content.thresholds = undefined;
			msg.content.details = undefined;
			await provider.sendMessage(makeNotification() as any, msg);
			const { title, message } = mockGotPost.mock.calls[0][1].form;
			expect(title).toBe(msg.content.title);
			expect(message).toBe(
				[
					msg.content.summary,
					"",
					"Monitor Details:",
					`• Name: ${msg.monitor.name}`,
					`• URL: ${msg.monitor.url}`,
					`• Type: ${msg.monitor.type}`,
					`• Status: ${msg.monitor.status}`,
					"",
					"View Incident: https://app.example.com/incidents/mon-1",
				].join("\n")
			);
		});
	});
});
