const SERVICE_NAME = "TelegramProvider";
import type { Notification } from "@/domain/notifications/notification.type.js";
import { NotificationProvider } from "@/domain/notifications/providers/INotificationProvider.js";
import type { NotificationMessage } from "@/domain/notifications/notification.type.js";
import { getTestMessage, incidentUrl } from "@/domain/notifications/providers/utils.js";
import got from "got";

export class TelegramProvider extends NotificationProvider {
	protected readonly serviceName = SERVICE_NAME;

	async sendTestAlert(notification: Partial<Notification>): Promise<boolean> {
		if (!notification.address || !notification.accessToken) {
			return false;
		}

		try {
			await got.post(`https://api.telegram.org/bot${notification.accessToken}/sendMessage`, {
				json: {
					chat_id: notification.address,
					...this.buildThreadParams(notification),
					text: getTestMessage(),
					parse_mode: "HTML",
				},
				...this.gotRequestOptions(),
			});
			return true;
		} catch (error) {
			this.logger.warn({ err: error }, "Telegram test alert failed");
			return false;
		}
	}

	async sendMessage(notification: Notification, message: NotificationMessage): Promise<boolean> {
		if (!notification.address || !notification.accessToken) {
			return false;
		}

		const text = this.buildTelegramText(message);

		try {
			await got.post(`https://api.telegram.org/bot${notification.accessToken}/sendMessage`, {
				json: {
					chat_id: notification.address,
					...this.buildThreadParams(notification),
					text,
					parse_mode: "HTML",
				},
				...this.gotRequestOptions(),
			});

			this.logger.info("Telegram notification sent");
			return true;
		} catch (error) {
			this.logger.warn({ err: error }, "Telegram alert failed");
			return false;
		}
	}

	// A forum supergroup takes the topic as message_thread_id. Without it, the message goes to the General topic.
	private buildThreadParams(notification: Partial<Notification>): { message_thread_id?: number } {
		return notification.telegramThreadId ? { message_thread_id: Number(notification.telegramThreadId) } : {};
	}

	private buildTelegramText(message: NotificationMessage): string {
		const lines: string[] = [];

		lines.push(`<b>${message.content.title}</b>`);
		lines.push(message.content.summary);
		lines.push("");

		lines.push("<b>Monitor Details:</b>");
		lines.push(`• Name: ${message.monitor.name}`);
		lines.push(`• URL: ${message.monitor.url}`);
		lines.push(`• Type: ${message.monitor.type}`);
		lines.push(`• Status: ${message.monitor.status}`);

		if (message.content.details && message.content.details.length > 0) {
			lines.push("");
			lines.push("<b>Additional Information:</b>");
			message.content.details.forEach((detail) => lines.push(`• ${detail}`));
		}

		if (message.content.thresholds && message.content.thresholds.length > 0) {
			lines.push("");
			lines.push("<b>Threshold Breaches:</b>");
			message.content.thresholds.forEach((breach) => {
				lines.push(`• ${breach.metric.toUpperCase()}: ${breach.formattedValue} (threshold: ${breach.threshold}${breach.unit})`);
			});
		}

		if (message.content.incident) {
			lines.push("");
			lines.push(`<a href="${incidentUrl(message)}">View Incident</a>`);
		}

		return lines.join("\n");
	}
}
