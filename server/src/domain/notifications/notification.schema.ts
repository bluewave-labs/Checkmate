import { NotificationChannels, NtfyAuthTypes } from "@/domain/notifications/notification.type.js";
import { z } from "zod";

export const notificationSchema = z.object({
	id: z.string(),
	userId: z.string(),
	teamId: z.string(),
	type: z.enum(NotificationChannels),
	notificationName: z.string(),
	address: z.string().optional(),
	webhookUrl: z.string().optional(),
	webhookUrlSet: z.boolean(),
	phone: z.string().optional(),
	homeserverUrl: z.string().optional(),
	roomId: z.string().optional(),
	accessToken: z.string().optional(),
	accessTokenSet: z.boolean(),
	accountSid: z.string().optional(),
	twilioPhoneNumber: z.string().optional(),
	topic: z.string().optional(),
	topicSet: z.boolean(),
	ntfyAuthType: z.enum(NtfyAuthTypes).optional(),
	ntfyUsername: z.string().optional(),
	telegramThreadId: z.string().optional(),
	createdAt: z.string(),
	updatedAt: z.string(),
});

export const notificationResponseSchema = notificationSchema.omit({ accessToken: true, webhookUrl: true, topic: true }).meta({ id: "Notification" });

export const notificationFieldsSchema = notificationSchema.omit({
	id: true,
	userId: true,
	teamId: true,
	accessTokenSet: true,
	webhookUrlSet: true,
	topicSet: true,
	createdAt: true,
	updatedAt: true,
});
