export const NotificationChannels = [
	"email",
	"slack",
	"discord",
	"webhook",
	"rocket_chat",
	"mattermost",
	"pager_duty",
	"matrix",
	"teams",
	"telegram",
	"pushover",
	"signalgrid",
	"teampager",
	"twilio",
	"ntfy",
] as const;
export type NotificationChannel = (typeof NotificationChannels)[number];

export const WebhookUrlChannels = [
	"webhook",
	"slack",
	"discord",
	"teams",
	"rocket_chat",
	"mattermost",
] as const satisfies readonly NotificationChannel[];
export type WebhookUrlChannel = (typeof WebhookUrlChannels)[number];

export interface Notification {
	id: string;
	userId: string;
	teamId: string;
	type: NotificationChannel;
	notificationName: string;
	address?: string;
	webhookUrlSet: boolean;
	phone?: string;
	homeserverUrl?: string;
	roomId?: string;
	accessTokenSet: boolean;
	accountSid?: string;
	twilioPhoneNumber?: string;
	topicSet: boolean;
	telegramThreadId?: string;
	createdAt: string;
	updatedAt: string;
}
