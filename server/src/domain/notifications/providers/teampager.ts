const SERVICE_NAME = "TeamPagerProvider";
import type { Notification, NotificationMessage, NotificationType } from "@/domain/notifications/notification.type.js";
import { NotificationProvider } from "@/domain/notifications/providers/INotificationProvider.js";
import { getTestMessage, incidentUrl } from "@/domain/notifications/providers/utils.js";
import got from "got";

// TeamPager pages on "firing" and resolves the open page with the same dedupKey on "resolved".
const RESOLVED_TYPES: readonly NotificationType[] = ["monitor_up", "threshold_resolved", "container_resolved"];

// One incident per monitor and per kind of alert, so a threshold recovery never closes a down page.
const DEDUP_SUFFIX: Partial<Record<NotificationType, string>> = {
	threshold_breach: "threshold",
	threshold_resolved: "threshold",
	container_breach: "container",
	container_resolved: "container",
};

interface TeamPagerPayload {
	summary: string;
	description: string;
	dedupKey: string;
	status: "firing" | "resolved";
}

export class TeamPagerProvider extends NotificationProvider {
	protected readonly serviceName = SERVICE_NAME;

	async sendTestAlert(notification: Partial<Notification>): Promise<boolean> {
		if (!notification.webhookUrl || !notification.accessToken) {
			return false;
		}

		try {
			await this.post(notification.webhookUrl, notification.accessToken, {
				summary: "Checkmate test notification",
				description: getTestMessage(),
				dedupKey: "checkmate-test",
				status: "firing",
			});
			return true;
		} catch (error) {
			this.logger.warn({ err: error }, "TeamPager test alert failed");
			return false;
		}
	}

	async sendMessage(notification: Notification, message: NotificationMessage): Promise<boolean> {
		if (!notification.webhookUrl || !notification.accessToken) {
			return false;
		}

		try {
			await this.post(notification.webhookUrl, notification.accessToken, this.buildPayload(message));
			this.logger.info("TeamPager notification sent");
			return true;
		} catch (error) {
			this.logger.warn({ err: error }, "TeamPager alert failed");
			return false;
		}
	}

	private async post(webhookUrl: string, secret: string, payload: TeamPagerPayload): Promise<void> {
		await got.post(webhookUrl, {
			json: payload,
			headers: { "X-Webhook-Key": secret },
			...this.gotRequestOptions(),
		});
	}

	private buildPayload(message: NotificationMessage): TeamPagerPayload {
		const suffix = DEDUP_SUFFIX[message.type];
		return {
			summary: message.content.title,
			description: this.buildDescription(message),
			dedupKey: suffix ? `checkmate-${message.monitor.id}-${suffix}` : `checkmate-${message.monitor.id}`,
			status: RESOLVED_TYPES.includes(message.type) ? "resolved" : "firing",
		};
	}

	private buildDescription(message: NotificationMessage): string {
		const lines: string[] = [message.content.summary, `Monitor: ${message.monitor.name} (${message.monitor.url})`];

		if (message.content.thresholds && message.content.thresholds.length > 0) {
			message.content.thresholds.forEach((breach) => {
				lines.push(`${breach.metric.toUpperCase()}: ${breach.formattedValue} (threshold: ${breach.threshold}${breach.unit})`);
			});
		}

		if (message.content.incident) {
			lines.push(`Incident: ${incidentUrl(message)}`);
		}

		return lines.join("\n");
	}
}
