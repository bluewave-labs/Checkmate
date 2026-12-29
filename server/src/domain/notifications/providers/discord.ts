const SERVICE_NAME = "DiscordProvider";
import type { AlertDiscordPayload, DiscordEmbedField, Notification } from "@/domain/notifications/notification.type.js";
import { NotificationProvider } from "@/domain/notifications/providers/INotificationProvider.js";
import { getTestMessage, truncate } from "@/domain/notifications/providers/utils.js";
import type { NotificationMessage, NotificationSeverity } from "@/domain/notifications/notification.type.js";
import got from "got";

const DISCORD_MAX_TITLE_LENGTH = 256;
const DISCORD_MAX_DESCRIPTION_LENGTH = 4096;
const DISCORD_MAX_FIELD_VALUE_LENGTH = 1024;
const DISCORD_MAX_EMBED_LENGTH = 6000;

export class DiscordProvider extends NotificationProvider {
	protected readonly serviceName = SERVICE_NAME;

	sendTestAlert = async (notification: Partial<Notification>) => {
		if (!notification.webhookUrl) {
			return false;
		}
		try {
			await got.post(notification.webhookUrl, {
				json: { content: getTestMessage() },
				headers: {
					"Content-Type": "application/json",
				},
				...this.gotRequestOptions(),
			});
			return true;
		} catch (error) {
			this.logger.warn({ err: error }, "Discord test alert failed");
			return false;
		}
	};

	async sendMessage(notification: Notification, message: NotificationMessage): Promise<boolean> {
		if (!notification.webhookUrl) {
			this.logger.warn("Discord notification missing webhook URL");
			return false;
		}

		const embed = this.buildDiscordEmbed(message);

		try {
			await got.post(notification.webhookUrl, {
				json: { embeds: [embed] },
				headers: {
					"Content-Type": "application/json",
				},
				...this.gotRequestOptions(),
			});
			return true;
		} catch (error) {
			this.logger.warn({ err: error }, "Discord notification failed");
			return false;
		}
	}

	private buildDiscordEmbed(message: NotificationMessage): AlertDiscordPayload {
		const colorMap: Record<NotificationSeverity, number> = {
			critical: 0xdc2626, // red-600
			warning: 0xf59e0b, // amber-500
			info: 0x3b82f6, // blue-500
			success: 0x10b981, // green-500
		};

		const color = colorMap[message.severity] ?? colorMap.info;

		const fields: Array<DiscordEmbedField> = [];

		// Add monitor details
		fields.push({
			name: "Monitor",
			value: message.monitor.name,
			inline: true,
		});

		fields.push({
			name: "Type",
			value: message.monitor.type.toUpperCase(),
			inline: true,
		});

		fields.push({
			name: "Status",
			value: message.monitor.status.charAt(0).toUpperCase() + message.monitor.status.slice(1),
			inline: true,
		});

		// Heartbeat monitors have no URL, and Discord rejects an embed with an empty field value
		if (message.monitor.url) {
			fields.push({
				name: "URL",
				value: message.monitor.url,
				inline: false,
			});
		}

		// Add threshold breaches if present
		if (message.content.thresholds && message.content.thresholds.length > 0) {
			const thresholdLines = message.content.thresholds
				.map((t) => `• **${t.metric.toUpperCase()}**: ${t.formattedValue} (threshold: ${t.threshold}${t.unit})`)
				.join("\n");

			fields.push({
				name: "Threshold Breaches",
				value: thresholdLines,
				inline: false,
			});
		}

		// Add details if present
		if (message.content.details && message.content.details.length > 0) {
			const detailsText = message.content.details.join("\n");
			fields.push({
				name: "Details",
				value: detailsText,
				inline: false,
			});
		}

		const title = truncate(message.content.title, DISCORD_MAX_TITLE_LENGTH);
		const cappedFields = fields.map((field) => ({ ...field, value: truncate(field.value, DISCORD_MAX_FIELD_VALUE_LENGTH) }));
		const usedLength = title.length + cappedFields.reduce((total, field) => total + field.name.length + field.value.length, 0);
		const maxDescriptionLength = Math.min(DISCORD_MAX_DESCRIPTION_LENGTH, DISCORD_MAX_EMBED_LENGTH - usedLength);

		return {
			title,
			description: truncate(message.content.summary, maxDescriptionLength),
			color,
			fields: cappedFields,
			timestamp: message.content.timestamp.toISOString(),
		};
	}
}
