import { describe, expect, it, jest } from "@jest/globals";
import { buildTestEmail, escapeHtml, getTestMessage } from "../../../../src/domain/notifications/providers/utils.ts";
import type { IEmailService } from "../../../../src/service/emailService.ts";

describe("notification utils", () => {
	describe("getTestMessage", () => {
		it("returns a non-empty string", () => {
			expect(getTestMessage()).toBe("This is a test notification from Checkmate");
		});
	});

	describe("buildTestEmail", () => {
		it("calls emailService.buildEmail with test template and context", async () => {
			const emailService = {
				buildEmail: jest.fn().mockResolvedValue("<html>test</html>"),
			} as unknown as IEmailService;

			const result = await buildTestEmail(emailService);

			expect(emailService.buildEmail).toHaveBeenCalledWith("testEmailTemplate", { testName: "Monitoring System" });
			expect(result).toBe("<html>test</html>");
		});

		it("returns undefined when buildEmail returns undefined", async () => {
			const emailService = {
				buildEmail: jest.fn().mockResolvedValue(undefined),
			} as unknown as IEmailService;

			const result = await buildTestEmail(emailService);

			expect(result).toBeUndefined();
		});
	});

	describe("escapeHtml", () => {
		it("escapes the characters that have a meaning in HTML", () => {
			expect(escapeHtml(`<a href="x">Tom & Jerry's</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&#039;s&lt;/a&gt;");
		});

		it("escapes an ampersand first, so entities it writes are not escaped again", () => {
			expect(escapeHtml("<")).toBe("&lt;");
			expect(escapeHtml("&lt;")).toBe("&amp;lt;");
		});

		it("leaves text without special characters unchanged", () => {
			expect(escapeHtml("API is down (503) 😀")).toBe("API is down (503) 😀");
		});
	});
});
