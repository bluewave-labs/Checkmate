import { describe, expect, it, jest, beforeEach } from "@jest/globals";
import { createMockLogger } from "../../../helpers/createMockLogger.ts";
import { makeNotification, makeMessage, makeMessageWithThresholds, makeMessageWithIncident } from "../../../helpers/notificationMessage.ts";
import { testNotificationProviderContract } from "../../../helpers/notificationProviderContract.ts";
import type { NotificationType } from "../../../../src/domain/notifications/notification.type.ts";

const mockGotPost = jest.fn().mockResolvedValue({});
jest.unstable_mockModule("got", () => ({ default: { post: mockGotPost } }));

const { TeamPagerProvider } = await import("../../../../src/domain/notifications/providers/teampager.ts");

const WEBHOOK_URL = "https://hooks.example.com/webhooks/org-1?scheduleId=board-1";

const createProvider = () => {
	const logger = createMockLogger();
	return { provider: new TeamPagerProvider(logger as any), logger };
};

const notification = () => makeNotification({ webhookUrl: WEBHOOK_URL, accessToken: "secret-abc" });

const sentPayload = () => mockGotPost.mock.calls[0][1].json;

testNotificationProviderContract("TeamPagerProvider", {
	create: () => {
		mockGotPost.mockResolvedValue({});
		return createProvider().provider;
	},
	makeNotification: () => notification(),
});

describe("TeamPagerProvider", () => {
	beforeEach(() => mockGotPost.mockReset().mockResolvedValue({}));

	describe("sendTestAlert", () => {
		it("posts a test page to the webhook URL with the secret header", async () => {
			expect(await createProvider().provider.sendTestAlert(notification())).toBe(true);
			expect(mockGotPost).toHaveBeenCalledWith(
				WEBHOOK_URL,
				expect.objectContaining({
					headers: { "X-Webhook-Key": "secret-abc" },
					json: expect.objectContaining({ dedupKey: "checkmate-test", status: "firing" }),
				})
			);
		});

		it("returns false when webhookUrl is missing", async () => {
			expect(await createProvider().provider.sendTestAlert(makeNotification({ webhookUrl: undefined }))).toBe(false);
			expect(mockGotPost).not.toHaveBeenCalled();
		});

		it("returns false when accessToken is missing", async () => {
			expect(await createProvider().provider.sendTestAlert(makeNotification({ accessToken: undefined }))).toBe(false);
			expect(mockGotPost).not.toHaveBeenCalled();
		});

		it("returns false and logs on error", async () => {
			mockGotPost.mockRejectedValue(new Error("401"));
			const { provider, logger } = createProvider();
			expect(await provider.sendTestAlert(notification())).toBe(false);
			expect(logger.warn).toHaveBeenCalledWith({ err: new Error("401") }, "TeamPager test alert failed");
		});
	});

	describe("sendMessage", () => {
		it("pages with the monitor's dedup key when a monitor goes down", async () => {
			const { provider } = createProvider();
			expect(await provider.sendMessage(notification(), makeMessage())).toBe(true);
			expect(mockGotPost.mock.calls[0][0]).toBe(WEBHOOK_URL);
			expect(mockGotPost.mock.calls[0][1].headers).toEqual({ "X-Webhook-Key": "secret-abc" });
			expect(sentPayload()).toEqual({
				summary: "Monitor Down: Test Monitor",
				description: 'Monitor "Test Monitor" is currently down.\nMonitor: Test Monitor (https://example.com)',
				dedupKey: "checkmate-mon-1",
				status: "firing",
			});
		});

		it("resolves the same page when the monitor comes back up", async () => {
			const { provider } = createProvider();
			await provider.sendMessage(notification(), makeMessage({ type: "monitor_up", severity: "success" }));
			expect(sentPayload()).toMatchObject({ dedupKey: "checkmate-mon-1", status: "resolved" });
		});

		it.each<[NotificationType, string, "firing" | "resolved"]>([
			["threshold_breach", "checkmate-mon-1-threshold", "firing"],
			["threshold_resolved", "checkmate-mon-1-threshold", "resolved"],
			["container_breach", "checkmate-mon-1-container", "firing"],
			["container_resolved", "checkmate-mon-1-container", "resolved"],
		])("keeps %s on its own page", async (type, dedupKey, status) => {
			const { provider } = createProvider();
			await provider.sendMessage(notification(), makeMessage({ type }));
			expect(sentPayload()).toMatchObject({ dedupKey, status });
		});

		it("lists threshold breaches in the description", async () => {
			const { provider } = createProvider();
			await provider.sendMessage(notification(), makeMessageWithThresholds());
			expect(sentPayload().description).toContain("CPU: 90.0% (threshold: 80%)");
		});

		it("links the incident to the monitor's incidents page", async () => {
			const { provider } = createProvider();
			await provider.sendMessage(notification(), makeMessageWithIncident());
			expect(sentPayload().description).toContain("Incident: https://app.example.com/incidents/mon-1");
		});

		it("returns false when webhookUrl is missing", async () => {
			expect(await createProvider().provider.sendMessage(makeNotification({ webhookUrl: undefined }), makeMessage())).toBe(false);
			expect(mockGotPost).not.toHaveBeenCalled();
		});

		it("returns false when accessToken is missing", async () => {
			expect(await createProvider().provider.sendMessage(makeNotification({ accessToken: undefined }), makeMessage())).toBe(false);
			expect(mockGotPost).not.toHaveBeenCalled();
		});

		it("returns false and logs on error", async () => {
			mockGotPost.mockRejectedValue(new Error("fail"));
			const { provider, logger } = createProvider();
			expect(await provider.sendMessage(notification(), makeMessage())).toBe(false);
			expect(logger.warn).toHaveBeenCalledWith({ err: new Error("fail") }, "TeamPager alert failed");
		});
	});
});
