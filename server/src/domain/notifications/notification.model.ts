import { Schema, model, type Types } from "mongoose";
import type { Notification, NotificationChannel } from "@/domain/notifications/notification.type.js";
import { NtfyAuthTypes } from "@/domain/notifications/notification.type.js";

interface NotificationDocument extends Omit<Notification, "id" | "userId" | "teamId" | "createdAt" | "updatedAt"> {
	_id: Types.ObjectId;
	userId: Types.ObjectId;
	teamId: Types.ObjectId;
	createdAt: Date;
	updatedAt: Date;
}

const NotificationSchema = new Schema<NotificationDocument>(
	{
		userId: {
			type: Schema.Types.ObjectId,
			ref: "User",
			immutable: true,
			required: true,
		},
		teamId: {
			type: Schema.Types.ObjectId,
			ref: "Team",
			immutable: true,
			required: true,
		},
		type: {
			type: String,
			enum: [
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
			] as NotificationChannel[],
			required: true,
		},
		notificationName: {
			type: String,
			required: true,
		},
		address: { type: String },
		webhookUrl: { type: String, select: false },
		webhookUrlSet: { type: Boolean, default: false },
		phone: { type: String },
		homeserverUrl: { type: String },
		roomId: { type: String },
		accessToken: { type: String, select: false },
		accessTokenSet: { type: Boolean, default: false },
		accountSid: { type: String },
		twilioPhoneNumber: { type: String },
		topic: { type: String, select: false },
		topicSet: { type: Boolean, default: false },
		ntfyAuthType: { type: String, enum: NtfyAuthTypes },
		ntfyUsername: { type: String },
		telegramThreadId: { type: String },
	},
	{
		timestamps: true,
	}
);

const NotificationModel = model<NotificationDocument>("Notification", NotificationSchema);

export type { NotificationDocument };
export { NotificationModel };
export default NotificationModel;
