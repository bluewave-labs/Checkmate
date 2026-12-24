const SERVICE_NAME = "TwilioProvider";
import type { Notification } from "@/domain/notifications/notification.type.js";
import { NotificationProvider } from "@/domain/notifications/providers/INotificationProvider.js";
import type { NotificationMessage } from "@/domain/notifications/notification.type.js";
import { getTestMessage, truncate } from "@/domain/notifications/providers/utils.js";
import got from "got";

// Twilio refuses a longer message (error 21617).
const TWILIO_MAX_BODY_LENGTH = 1600;
// A single "…" would make Twilio send the whole text in an encoding that needs more than twice as many SMS segments.
const SMS_ENDING = "...";

export class TwilioProvider extends NotificationProvider {
	protected readonly serviceName = SERVICE_NAME;

	async sendTestAlert(notification: Partial<Notification>): Promise<boolean> {
		if (!notification.accountSid || !notification.accessToken || !notification.phone || !notification.twilioPhoneNumber) {
			return false;
		}

		try {
			await got.post(`https://api.twilio.com/2010-04-01/Accounts/${notification.accountSid}/Messages.json`, {
				form: {
					To: notification.phone,
					From: notification.twilioPhoneNumber,
					Body: getTestMessage(),
				},
				username: notification.accountSid,
				password: notification.accessToken,
				...this.gotRequestOptions(),
			});
			return true;
		} catch (error) {
			this.logger.warn({ err: error }, "Twilio test alert failed");
			return false;
		}
	}

	async sendMessage(notification: Notification, message: NotificationMessage): Promise<boolean> {
		if (!notification.accountSid || !notification.accessToken || !notification.phone || !notification.twilioPhoneNumber) {
			return false;
		}

		const text = this.buildSmsText(message);

		try {
			await got.post(`https://api.twilio.com/2010-04-01/Accounts/${notification.accountSid}/Messages.json`, {
				form: {
					To: notification.phone,
					From: notification.twilioPhoneNumber,
					Body: text,
				},
				username: notification.accountSid,
				password: notification.accessToken,
				...this.gotRequestOptions(),
			});

			this.logger.info("Twilio SMS notification sent");
			return true;
		} catch (error) {
			this.logger.warn({ err: error }, "Twilio SMS alert failed");
			return false;
		}
	}

	private buildSmsText(message: NotificationMessage): string {
		const lines: string[] = ["", ""];

		lines.push(`URL: ${message.monitor.url}`);
		lines.push(`Status: ${message.monitor.status}`);

		if (message.content.thresholds && message.content.thresholds.length > 0) {
			message.content.thresholds.forEach((breach) => {
				lines.push(`${breach.metric.toUpperCase()}: ${breach.formattedValue}`);
			});
		}

		// Shorten the title and summary first, so that the URL and status still arrive.
		const facts = lines.join("\n");
		const heading = `${message.content.title}\n${message.content.summary}`;
		const body = truncate(heading, Math.max(TWILIO_MAX_BODY_LENGTH - facts.length, SMS_ENDING.length), SMS_ENDING) + facts;
		return truncate(body, TWILIO_MAX_BODY_LENGTH, SMS_ENDING);
	}
}
