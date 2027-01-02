import { z } from "zod";
import type { Notification, NotificationChannel } from "@/Types/Notification";

type StoredSecrets = Pick<
	Notification,
	"type" | "accessTokenSet" | "webhookUrlSet" | "topicSet"
>;
type SecretFlag = "accessTokenSet" | "webhookUrlSet" | "topicSet";

const WEBHOOK_URL_REQUIRED = "Webhook URL is required";
const INVALID_URL = "Please enter a valid URL";
const HTTP_ONLY = /^https?$/;
const HTTPS_ONLY = /^https$/;

const secret = (message: string, isStored: boolean) => {
	if (isStored) return z.string();
	return z.string().min(1, message);
};

const webhookUrl = (isStored: boolean, protocol?: RegExp) => {
	const url = z.string().url({ protocol, message: INVALID_URL });
	if (isStored) return z.union([z.literal(""), url]);
	return z.string().min(1, WEBHOOK_URL_REQUIRED).pipe(url);
};

const baseSchema = z.object({
	notificationName: z
		.string()
		.min(1, "Notification name is required")
		.max(100, "Notification name must be at most 100 characters"),
});

export const createNotificationSchema = (stored: StoredSecrets | null = null) => {
	const isStored = (type: NotificationChannel, flag: SecretFlag): boolean =>
		stored?.type === type && stored[flag];

	return z.discriminatedUnion("type", [
		baseSchema.extend({
			type: z.literal("email"),
			address: z
				.string()
				.min(1, "Email is required")
				.email("Please enter a valid email address"),
		}),
		baseSchema.extend({
			type: z.literal("slack"),
			webhookUrl: webhookUrl(isStored("slack", "webhookUrlSet")),
		}),
		baseSchema.extend({
			type: z.literal("discord"),
			webhookUrl: webhookUrl(isStored("discord", "webhookUrlSet")),
		}),
		baseSchema.extend({
			type: z.literal("webhook"),
			webhookUrl: webhookUrl(isStored("webhook", "webhookUrlSet")),
		}),
		baseSchema.extend({
			type: z.literal("rocket_chat"),
			webhookUrl: webhookUrl(isStored("rocket_chat", "webhookUrlSet"), HTTP_ONLY),
		}),
		baseSchema.extend({
			type: z.literal("mattermost"),
			webhookUrl: webhookUrl(isStored("mattermost", "webhookUrlSet"), HTTP_ONLY),
		}),
		baseSchema.extend({
			type: z.literal("pager_duty"),
			accessToken: secret(
				"Integration key is required",
				isStored("pager_duty", "accessTokenSet")
			),
		}),
		baseSchema.extend({
			type: z.literal("matrix"),
			homeserverUrl: z.string().min(1, "Homeserver URL is required").url(INVALID_URL),
			roomId: z.string().min(1, "Room ID is required"),
			accessToken: secret(
				"Access token is required",
				isStored("matrix", "accessTokenSet")
			),
		}),
		baseSchema.extend({
			type: z.literal("teams"),
			webhookUrl: webhookUrl(isStored("teams", "webhookUrlSet")),
		}),
		baseSchema.extend({
			type: z.literal("telegram"),
			address: z.string().min(1, "Chat ID is required"),
			accessToken: secret(
				"Bot token is required",
				isStored("telegram", "accessTokenSet")
			),
			telegramThreadId: z
				.string()
				.regex(/^\d*$/, "Topic ID must be a positive number")
				.optional(),
		}),
		baseSchema.extend({
			type: z.literal("pushover"),
			address: z.string().min(1, "User key is required"),
			accessToken: secret(
				"App token is required",
				isStored("pushover", "accessTokenSet")
			),
		}),
		baseSchema.extend({
			type: z.literal("signalgrid"),
			address: z.string().min(1, "Channel is required"),
			accessToken: secret(
				"Client key is required",
				isStored("signalgrid", "accessTokenSet")
			),
		}),
		baseSchema.extend({
			type: z.literal("teampager"),
			webhookUrl: webhookUrl(isStored("teampager", "webhookUrlSet"), HTTPS_ONLY),
			accessToken: secret(
				"Webhook secret is required",
				isStored("teampager", "accessTokenSet")
			),
		}),
		baseSchema.extend({
			type: z.literal("twilio"),
			accountSid: z.string().min(1, "Account SID is required"),
			accessToken: secret("Auth token is required", isStored("twilio", "accessTokenSet")),
			phone: z.string().min(1, "Recipient phone number is required"),
			twilioPhoneNumber: z.string().min(1, "Twilio phone number is required"),
		}),
		baseSchema.extend({
			type: z.literal("ntfy"),
			address: z.string().min(1, "Server URL is required").url(INVALID_URL),
			topic: secret("Topic is required", isStored("ntfy", "topicSet")),
		}),
	]);
};

export type NotificationFormData = z.infer<ReturnType<typeof createNotificationSchema>>;
