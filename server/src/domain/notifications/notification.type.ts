import type { HardwareMetricKey } from "@/domain/monitors/monitor.type.js";
import type { z } from "zod";
import type { notificationFieldsSchema, notificationSchema, notificationResponseSchema } from "@/domain/notifications/notification.schema.js";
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

// ntfy servers accept either a bearer access token or HTTP basic credentials.
// Both store their secret in `accessToken`; basic auth pairs it with `ntfyUsername`.
export const NtfyAuthTypes = ["none", "token", "basic"] as const;
export type NtfyAuthType = (typeof NtfyAuthTypes)[number];

export type Notification = z.infer<typeof notificationSchema>;
export type NotificationResponse = z.infer<typeof notificationResponseSchema>;
export type NotificationCredentials = Pick<Notification, "accessToken" | "webhookUrl" | "topic">;
export type NotificationEdit = Partial<z.infer<typeof notificationFieldsSchema>> & { type: NotificationChannel; clearAccessToken?: boolean };

export interface AlertPagerDutyPayload {
	routing_key?: string;
	dedup_key?: string;
	event_action?: "trigger" | "resolve";
	payload: Record<string, unknown>;
}

export interface AlertMatrixPayload {
	plainText: string;
	htmlText: string;
}

export interface DiscordEmbedField {
	name: string;
	value: string;
	inline?: boolean;
}

export interface AlertDiscordPayload {
	title: string;
	description: string;
	color: number;
	fields: DiscordEmbedField[];
	timestamp: string;
}

/**
 * Unified notification message types for cross-provider consistency
 * Part of notification system unification effort
 */

export type NotificationType =
	"monitor_down" | "monitor_up" | "threshold_breach" | "threshold_resolved" | "container_breach" | "container_resolved" | "test";

export type NotificationSeverity = "critical" | "warning" | "info" | "success";

export interface MonitorInfo {
	id: string;
	name: string;
	url: string;
	type: string;
	status: string;
}

export interface ThresholdBreach {
	metric: HardwareMetricKey;
	currentValue: number;
	threshold: number;
	unit: string;
	formattedValue: string; // e.g., "85%" or "72°C"
}

export interface IncidentInfo {
	id: string;
	url: string;
	createdAt: Date;
	resolvedAt?: Date;
	duration?: string;
}

export interface NotificationContent {
	title: string;
	summary: string;
	details?: string[];
	thresholds?: ThresholdBreach[];
	incident?: IncidentInfo;
	timestamp: Date;
}

export interface NotificationMessage {
	type: NotificationType;
	severity: NotificationSeverity;
	monitor: MonitorInfo;
	content: NotificationContent;
	clientHost: string;
	metadata: {
		teamId: string;
	};
}
