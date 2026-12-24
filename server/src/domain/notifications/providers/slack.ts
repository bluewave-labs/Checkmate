const SERVICE_NAME = "SlackProvider";
import type { Notification } from "@/domain/notifications/notification.type.js";
import { NotificationProvider } from "@/domain/notifications/providers/INotificationProvider.js";
import type { NotificationMessage } from "@/domain/notifications/notification.type.js";
import { getTestMessage, incidentUrl } from "@/domain/notifications/providers/utils.js";
import got from "got";

// Slack rejects the whole message when one of its texts is longer than this.
const SLACK_MAX_HEADER_LENGTH = 150;
const SLACK_MAX_SECTION_LENGTH = 3000;
const SLACK_MAX_FIELD_LENGTH = 2000;

export class SlackProvider extends NotificationProvider {
	protected readonly serviceName = SERVICE_NAME;

	async sendTestAlert(notification: Partial<Notification>): Promise<boolean> {
		if (!notification.webhookUrl) {
			return false;
		}

		try {
			await got.post(notification.webhookUrl, {
				json: { text: getTestMessage() },
				headers: {
					"Content-Type": "application/json",
				},
				...this.gotRequestOptions(),
			});
			return true;
		} catch (error) {
			this.logger.warn({ err: error }, "Slack test alert failed");
			return false;
		}
	}

	/**
	 * New unified message format - builds Slack Block Kit payload from NotificationMessage
	 */
	async sendMessage(notification: Notification, message: NotificationMessage): Promise<boolean> {
		if (!notification.webhookUrl) {
			return false;
		}

		const payload = this.buildSlackPayload(message);

		try {
			await got.post(notification.webhookUrl, {
				json: payload,
				headers: {
					"Content-Type": "application/json",
				},
				...this.gotRequestOptions(),
			});
			this.logger.info("Slack notification sent");
			return true;
		} catch (error) {
			this.logger.warn({ err: error }, "Slack alert failed");
			return false;
		}
	}

	// Drop half of a surrogate pair at the cut, so an emoji is never split.
	private truncate(text: string, maxLength: number): string {
		if (text.length <= maxLength) return text;
		return `${text.slice(0, maxLength - 1).replace(/[\uD800-\uDBFF]$/, "")}…`;
	}

	/**
	 * Build Slack Block Kit payload from NotificationMessage
	 * Uses Slack's rich formatting with sections, fields, and context blocks
	 */
	private buildSlackPayload(message: NotificationMessage): object {
		const blocks: unknown[] = [];

		// Determine color based on severity
		const colorMap = {
			critical: "#FF0000", // Red
			warning: "#FFA500", // Orange
			success: "#00FF00", // Green
			info: "#0000FF", // Blue
		};
		const color = colorMap[message.severity] || "#808080";

		// Header block with title
		blocks.push({
			type: "header",
			text: {
				type: "plain_text",
				text: this.truncate(message.content.title, SLACK_MAX_HEADER_LENGTH),
				emoji: true,
			},
		});

		// Summary section
		blocks.push({
			type: "section",
			text: {
				type: "mrkdwn",
				text: this.truncate(message.content.summary, SLACK_MAX_SECTION_LENGTH),
			},
		});

		// Monitor details as fields
		const monitorFields = [
			{ type: "mrkdwn", text: `*Name:*\n${message.monitor.name}` },
			{ type: "mrkdwn", text: `*Type:*\n${message.monitor.type}` },
			{ type: "mrkdwn", text: `*Status:*\n${message.monitor.status}` },
			{ type: "mrkdwn", text: `*URL:*\n${message.monitor.url}` },
		].map((field) => ({ ...field, text: this.truncate(field.text, SLACK_MAX_FIELD_LENGTH) }));

		blocks.push({
			type: "section",
			fields: monitorFields,
		});

		// Divider
		blocks.push({ type: "divider" });

		// Threshold breaches (if any)
		if (message.content.thresholds && message.content.thresholds.length > 0) {
			const thresholdText = message.content.thresholds
				.map((breach) => `• *${breach.metric.toUpperCase()}:* ${breach.formattedValue} (threshold: ${breach.threshold}${breach.unit})`)
				.join("\n");

			blocks.push({
				type: "section",
				text: {
					type: "mrkdwn",
					text: this.truncate(`*Threshold Breaches:*\n${thresholdText}`, SLACK_MAX_SECTION_LENGTH),
				},
			});

			blocks.push({ type: "divider" });
		}

		// Additional details (if any)
		if (message.content.details && message.content.details.length > 0) {
			const detailsText = message.content.details.map((detail) => `• ${detail}`).join("\n");

			blocks.push({
				type: "section",
				text: {
					type: "mrkdwn",
					text: this.truncate(`*Additional Information:*\n${detailsText}`, SLACK_MAX_SECTION_LENGTH),
				},
			});
		}

		// Incident link button (if incident exists)
		if (message.content.incident) {
			blocks.push({
				type: "actions",
				elements: [
					{
						type: "button",
						text: {
							type: "plain_text",
							text: "View Incident",
							emoji: true,
						},
						url: incidentUrl(message),
						style: "primary",
					},
				],
			});
		}

		// Context footer with timestamp
		blocks.push({
			type: "context",
			elements: [
				{
					type: "mrkdwn",
					text: `Checkmate | ${new Date(message.content.timestamp).toUTCString()}`,
				},
			],
		});

		// Return Slack payload with blocks and attachment color
		return {
			blocks,
			attachments: [
				{
					color,
					blocks: [], // Empty blocks in attachment for color bar
				},
			],
		};
	}
}
