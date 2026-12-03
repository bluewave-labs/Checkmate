const SERVICE_NAME = "GoogleChatProvider";
import { getMonitorPath, MonitorTypes, type MonitorType } from "@/domain/monitors/monitor.type.js";
import type { Notification, NotificationMessage } from "@/domain/notifications/notification.type.js";
import { NotificationProvider } from "@/domain/notifications/providers/INotificationProvider.js";
import { CLIENT_HOST_FALLBACK, getTestMessage } from "@/domain/notifications/providers/utils.js";
import got from "got";

// Google Chat card v2 payload, limited to the widgets this provider sends.
// https://developers.google.com/workspace/chat/api/reference/rest/v1/cards
type GoogleChatDecoratedText = { decoratedText: { topLabel?: string; text: string; wrapText?: boolean } };
type GoogleChatTextParagraph = { textParagraph: { text: string } };
type GoogleChatButton = { text: string; onClick: { openLink: { url: string } } };
type GoogleChatButtonList = { buttonList: { buttons: GoogleChatButton[] } };
type GoogleChatWidget = GoogleChatDecoratedText | GoogleChatTextParagraph | GoogleChatButtonList;
type GoogleChatSection = { header?: string; widgets: GoogleChatWidget[] };
type GoogleChatCard = { header: { title: string }; sections: GoogleChatSection[] };
// fallbackText is the plain-text description of the card (used e.g. in mobile notifications); no `text` body, so the title isn't shown twice.
type GoogleChatPayload = { fallbackText: string; cardsV2: [{ cardId: string; card: GoogleChatCard }] };

const CARD_ID = "checkmate-notification";

const SEVERITY_COLORS: Record<NotificationMessage["severity"], string> = {
	critical: "#FF0000",
	warning: "#FFA500",
	success: "#00AA00",
	info: "#0000FF",
};

// Card text widgets render a subset of HTML, so user-controlled values are escaped.
const escapeHtml = (value: string): string => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export class GoogleChatProvider extends NotificationProvider {
	protected readonly serviceName = SERVICE_NAME;

	async sendTestAlert(notification: Partial<Notification>): Promise<boolean> {
		if (!notification.address) {
			return false;
		}

		try {
			await got.post(notification.address, {
				json: this.buildTestPayload(),
				headers: {
					"Content-Type": "application/json; charset=UTF-8",
				},
				...this.gotRequestOptions(),
			});
			return true;
		} catch (error) {
			this.logger.warn({ err: error }, "Google Chat test alert failed");
			return false;
		}
	}

	async sendMessage(notification: Notification, message: NotificationMessage): Promise<boolean> {
		if (!notification.address) {
			return false;
		}

		try {
			await got.post(notification.address, {
				json: this.buildPayload(message),
				headers: {
					"Content-Type": "application/json; charset=UTF-8",
				},
				...this.gotRequestOptions(),
			});
			this.logger.info("Google Chat notification sent");
			return true;
		} catch (error) {
			this.logger.warn({ err: error }, "Google Chat notification failed");
			return false;
		}
	}

	// Sends the same card format as real alerts, so the "Test" button checks that the webhook accepts it.
	private buildTestPayload(): GoogleChatPayload {
		const text = getTestMessage();
		return {
			fallbackText: text,
			cardsV2: [
				{
					cardId: CARD_ID,
					card: {
						header: { title: "Checkmate test notification" },
						sections: [{ widgets: [{ textParagraph: { text } }] }],
					},
				},
			],
		};
	}

	private buildPayload(message: NotificationMessage): GoogleChatPayload {
		const color = SEVERITY_COLORS[message.severity] ?? "#808080";
		const monitorWidgets: GoogleChatWidget[] = [
			{ textParagraph: { text: escapeHtml(message.content.summary) } },
			{ decoratedText: { topLabel: "Monitor", text: escapeHtml(message.monitor.name) } },
			{ decoratedText: { topLabel: "Status", text: `<font color="${color}"><b>${escapeHtml(message.monitor.status)}</b></font>` } },
			{ decoratedText: { topLabel: "Type", text: escapeHtml(message.monitor.type) } },
		];
		// Heartbeat monitors have no URL; an empty decoratedText would be invalid.
		if (message.monitor.url?.trim()) {
			monitorWidgets.push({ decoratedText: { topLabel: "URL", text: escapeHtml(message.monitor.url), wrapText: true } });
		}
		const sections: GoogleChatSection[] = [{ widgets: monitorWidgets }];

		if (message.content.thresholds?.length) {
			sections.push({
				header: "Threshold breaches",
				widgets: message.content.thresholds.map((breach) => ({
					decoratedText: {
						topLabel: breach.metric.toUpperCase(),
						text: escapeHtml(`${breach.formattedValue} (threshold: ${breach.threshold}${breach.unit})`),
					},
				})),
			});
		}

		if (message.content.details?.length) {
			sections.push({
				header: "Details",
				widgets: [{ textParagraph: { text: message.content.details.map((detail) => `• ${escapeHtml(detail)}`).join("<br>") } }],
			});
		}

		const buttons: GoogleChatButton[] = [];
		const monitorUrl = this.monitorUrl(message);
		if (monitorUrl) {
			buttons.push({ text: "Open monitor", onClick: { openLink: { url: monitorUrl } } });
		}
		const incidentLink = message.content.incident?.url.trim();
		if (incidentLink) {
			buttons.push({ text: "View incident", onClick: { openLink: { url: incidentLink } } });
		}

		sections.push({
			widgets: [
				{ textParagraph: { text: `<font color="#808080">Checkmate | ${new Date(message.content.timestamp).toUTCString()}</font>` } },
				...(buttons.length > 0 ? [{ buttonList: { buttons } }] : []),
			],
		});

		// header.title and fallbackText are plain text fields, so the title is sent unescaped.
		return {
			fallbackText: message.content.title,
			cardsV2: [{ cardId: CARD_ID, card: { header: { title: message.content.title }, sections } }],
		};
	}

	private monitorUrl(message: NotificationMessage): string | undefined {
		const clientHost = message.clientHost?.trim();
		if (!clientHost || clientHost === CLIENT_HOST_FALLBACK) {
			return undefined;
		}

		// A message whose type has no details page gets no link.
		const type = message.monitor.type;
		if (!MonitorTypes.some((t) => t === type)) {
			return undefined;
		}

		return `${clientHost}/${getMonitorPath(type as MonitorType)}/${message.monitor.id}`;
	}
}
