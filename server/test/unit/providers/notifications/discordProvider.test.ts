import { describe, expect, it, jest } from "@jest/globals";
import { createMockLogger } from "../../../helpers/createMockLogger.ts";
import { makeNotification, makeMessage, makeMessageWithThresholds, makeMessageWithIncident } from "../../../helpers/notificationMessage.ts";
import { testNotificationProviderContract } from "../../../helpers/notificationProviderContract.ts";

const mockGotPost = jest.fn().mockResolvedValue({});
jest.unstable_mockModule("got", () => ({ default: { post: mockGotPost } }));

const { DiscordProvider } = await import("../../../../src/domain/notifications/providers/discord.ts");

const createProvider = () => {
	const logger = createMockLogger();
	const provider = new DiscordProvider(logger as any);
	return { provider, logger };
};

testNotificationProviderContract("DiscordProvider", {
	create: () => {
		mockGotPost.mockResolvedValue({});
		return createProvider().provider;
	},
	makeNotification: () => makeNotification(),
});

describe("DiscordProvider", () => {
	beforeEach(() => mockGotPost.mockReset().mockResolvedValue({}));

	describe("sendTestAlert", () => {
		it("sends test message and returns true", async () => {
			const { provider } = createProvider();
			const result = await provider.sendTestAlert(makeNotification());
			expect(result).toBe(true);
			expect(mockGotPost).toHaveBeenCalledWith(
				"https://hooks.example.com/services/T000/B000",
				expect.objectContaining({ json: expect.objectContaining({ content: expect.any(String) }) })
			);
		});

		it("returns false when the webhook URL is missing", async () => {
			const { provider } = createProvider();
			expect(await provider.sendTestAlert(makeNotification({ webhookUrl: "" }))).toBe(false);
		});

		it("returns false and logs on error", async () => {
			mockGotPost.mockRejectedValue(new Error("network"));
			const { provider, logger } = createProvider();
			expect(await provider.sendTestAlert(makeNotification())).toBe(false);
			expect(logger.warn).toHaveBeenCalledWith({ err: new Error("network") }, "Discord test alert failed");
		});

		it("handles undefined thrown values", async () => {
			mockGotPost.mockRejectedValue(undefined);
			const { provider, logger } = createProvider();
			expect(await provider.sendTestAlert(makeNotification())).toBe(false);
			expect(logger.warn).toHaveBeenCalledWith({ err: undefined }, "Discord test alert failed");
		});
	});

	describe("sendMessage", () => {
		it("sends embed and returns true", async () => {
			const { provider } = createProvider();
			const result = await provider.sendMessage(makeNotification() as any, makeMessage());
			expect(result).toBe(true);
			expect(mockGotPost).toHaveBeenCalledWith(
				"https://hooks.example.com/services/T000/B000",
				expect.objectContaining({ json: expect.objectContaining({ embeds: expect.any(Array) }) })
			);
		});

		it("returns false when the webhook URL is missing", async () => {
			const { provider } = createProvider();
			expect(await provider.sendMessage(makeNotification({ webhookUrl: "" }) as any, makeMessage())).toBe(false);
		});

		it("returns false and logs on error", async () => {
			mockGotPost.mockRejectedValue(new Error("fail"));
			const { provider, logger } = createProvider();
			expect(await provider.sendMessage(makeNotification() as any, makeMessage())).toBe(false);
			expect(logger.warn).toHaveBeenCalledWith({ err: new Error("fail") }, "Discord notification failed");
		});

		it("handles undefined thrown values in sendMessage", async () => {
			mockGotPost.mockRejectedValue(undefined);
			const { provider, logger } = createProvider();
			expect(await provider.sendMessage(makeNotification() as any, makeMessage())).toBe(false);
			expect(logger.warn).toHaveBeenCalledWith({ err: undefined }, "Discord notification failed");
		});

		it("includes threshold breaches in embed fields", async () => {
			const { provider } = createProvider();
			await provider.sendMessage(makeNotification() as any, makeMessageWithThresholds());
			const payload = mockGotPost.mock.calls[0][1].json;
			const fields = payload.embeds[0].fields;
			expect(fields.some((f: any) => f.name === "Threshold Breaches")).toBe(true);
		});

		it("includes details in embed fields", async () => {
			const { provider } = createProvider();
			await provider.sendMessage(makeNotification() as any, makeMessage());
			const fields = mockGotPost.mock.calls[0][1].json.embeds[0].fields;
			expect(fields.some((f: any) => f.name === "Details")).toBe(true);
		});

		it("maps all severity levels to colors", async () => {
			const { provider } = createProvider();
			for (const severity of ["critical", "warning", "success", "info"] as const) {
				mockGotPost.mockClear();
				await provider.sendMessage(makeNotification() as any, makeMessage({ severity }));
				const color = mockGotPost.mock.calls[0][1].json.embeds[0].color;
				expect(color).toBeGreaterThan(0);
			}
		});

		it("uses info color for unknown severity", async () => {
			const { provider } = createProvider();
			await provider.sendMessage(makeNotification() as any, makeMessage({ severity: "unknown" as any }));
			const color = mockGotPost.mock.calls[0][1].json.embeds[0].color;
			expect(color).toBe(0x3b82f6);
		});

		it("omits threshold fields when not present", async () => {
			const { provider } = createProvider();
			const msg = makeMessage();
			msg.content.thresholds = undefined;
			msg.content.details = undefined;
			await provider.sendMessage(makeNotification() as any, msg);
			const fields = mockGotPost.mock.calls[0][1].json.embeds[0].fields;
			expect(fields.some((f: any) => f.name === "Threshold Breaches")).toBe(false);
			expect(fields.some((f: any) => f.name === "Details")).toBe(false);
		});

		it("keeps every text within the limits of Discord", async () => {
			const { provider } = createProvider();
			const name = "n".repeat(5000);
			const message = makeMessageWithThresholds();
			message.monitor = { ...message.monitor, name, url: `https://example.com/${name}` };
			message.content.title = `Container Alert: ${name}`;
			message.content.summary = name;
			message.content.details = Array.from({ length: 300 }, (_, i) => `Container service-${i} is stopped`);
			message.content.thresholds = Array.from({ length: 200 }, () => message.content.thresholds![0]!);
			await provider.sendMessage(makeNotification() as any, message);
			const embed = mockGotPost.mock.calls[0][1].json.embeds[0];
			expect(embed.title).toHaveLength(256);
			expect(embed.title).toMatch(/^Container Alert: n+…$/);
			const values = Object.fromEntries(embed.fields.map((f: any) => [f.name, f.value]));
			expect(values.Monitor).toHaveLength(1024);
			expect(values.URL).toHaveLength(1024);
			expect(values["Threshold Breaches"]).toHaveLength(1024);
			expect(values.Details).toHaveLength(1024);
			expect(values.Details).toContain("Container service-0 is stopped");
			const fieldsLength = embed.fields.reduce((total: number, f: any) => total + f.name.length + f.value.length, 0);
			expect(embed.title.length + embed.description.length + fieldsLength).toBe(6000);
			expect(embed.description).toMatch(/^n+…$/);
		});

		it("allows a description up to the limit of Discord when the rest is short", async () => {
			const { provider } = createProvider();
			const message = makeMessage();
			message.content.summary = "s".repeat(5000);
			await provider.sendMessage(makeNotification() as any, message);
			expect(mockGotPost.mock.calls[0][1].json.embeds[0].description).toHaveLength(4096);
		});

		it("sends texts that fit unchanged", async () => {
			const { provider } = createProvider();
			const message = makeMessage();
			await provider.sendMessage(makeNotification() as any, message);
			const embed = mockGotPost.mock.calls[0][1].json.embeds[0];
			expect(embed.title).toBe(message.content.title);
			expect(embed.description).toBe(message.content.summary);
			expect(embed.fields.find((f: any) => f.name === "Monitor").value).toBe(message.monitor.name);
			expect(embed.fields.find((f: any) => f.name === "URL").value).toBe(message.monitor.url);
		});

		it("sends no empty field for a heartbeat monitor, which has no URL", async () => {
			const { provider } = createProvider();
			const message = makeMessage();
			message.monitor = { ...message.monitor, type: "heartbeat", url: "" };
			await provider.sendMessage(makeNotification() as any, message);
			const { fields } = mockGotPost.mock.calls[0][1].json.embeds[0];
			expect(fields.map((f: any) => f.name)).toEqual(["Monitor", "Type", "Status", "Details"]);
			expect(fields.every((f: any) => f.value.length > 0)).toBe(true);
		});
	});
});
