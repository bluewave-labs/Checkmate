import { z } from "zod";
import { NtfyAuthTypes } from "@/domain/notifications/notification.type.js";
import { notificationFieldsSchema, notificationResponseSchema } from "@/domain/notifications/notification.schema.js";
import { refineSecretClear } from "./shared.js";
//****************************************
// Notification Validations
//****************************************

// ntfy stores its secret in accessToken for both auth types: the bearer token for
// "token", the password for "basic". Reject partially filled credentials so a channel
// can't be saved looking authenticated while posting anonymously.
const refineNtfyAuth = (body: { ntfyAuthType?: string; ntfyUsername?: string; accessToken?: string }, ctx: z.RefinementCtx) => {
	const authType = body.ntfyAuthType ?? "none";

	if (authType === "none") {
		if (body.accessToken) {
			ctx.addIssue({ code: "custom", path: ["accessToken"], message: "Select an authentication type to use an access token" });
		}
		if (body.ntfyUsername) {
			ctx.addIssue({ code: "custom", path: ["ntfyUsername"], message: "Select an authentication type to use a username" });
		}
		return;
	}

	if (authType === "token") {
		if (!body.accessToken) {
			ctx.addIssue({ code: "custom", path: ["accessToken"], message: "Access token is required for token authentication" });
		}
		if (body.ntfyUsername) {
			ctx.addIssue({ code: "custom", path: ["ntfyUsername"], message: "Username is only used with basic authentication" });
		}
		return;
	}

	if (!body.ntfyUsername) {
		ctx.addIssue({ code: "custom", path: ["ntfyUsername"], message: "Username is required for basic authentication" });
	}
	if (!body.accessToken) {
		ctx.addIssue({ code: "custom", path: ["accessToken"], message: "Password is required for basic authentication" });
	}
};

export const notificationChannelValidation = z.discriminatedUnion("type", [
	// Email notification
	z.object({
		notificationName: z.string().min(1, "Notification name is required"),
		type: z.literal("email"),
		address: z.email("Please enter a valid e-mail address").describe("the email address to send to"),
	}),
	// Webhook notification
	z.object({
		notificationName: z.string().min(1, "Notification name is required"),
		type: z.literal("webhook"),
		webhookUrl: z.url({ message: "Please enter a valid Webhook URL" }),
	}),
	// Rocket.Chat notification
	z.object({
		notificationName: z.string().min(1, "Notification name is required"),
		type: z.literal("rocket_chat"),
		webhookUrl: z.url({
			protocol: /^https?$/,
			message: "Please enter a valid Rocket.Chat webhook URL",
		}),
	}),
	// Mattermost notification
	z.object({
		notificationName: z.string().min(1, "Notification name is required"),
		type: z.literal("mattermost"),
		webhookUrl: z.url({
			protocol: /^https?$/,
			message: "Please enter a valid Mattermost webhook URL",
		}),
	}),
	// Slack notification
	z.object({
		notificationName: z.string().min(1, "Notification name is required"),
		type: z.literal("slack"),
		webhookUrl: z.url({ message: "Please enter a valid Webhook URL" }),
	}),
	// Discord notification
	z.object({
		notificationName: z.string().min(1, "Notification name is required"),
		type: z.literal("discord"),
		webhookUrl: z.url({ message: "Please enter a valid Webhook URL" }),
	}),
	// PagerDuty notification
	z.object({
		notificationName: z.string().min(1, "Notification name is required"),
		type: z.literal("pager_duty"),
		accessToken: z.string().min(1, "PagerDuty integration key is required").describe("the integration key"),
	}),
	// Matrix notification
	z.object({
		notificationName: z.string().min(1, "Notification name is required"),
		type: z.literal("matrix"),
		homeserverUrl: z.url({ message: "Please enter a valid Homeserver URL" }),
		roomId: z.string().min(1, "Room ID is required").describe("a room id, or a room alias starting with #"),
		accessToken: z.string().min(1, "Access Token is required").describe("the access token of the account that posts"),
	}),
	// Teams notification
	z.object({
		notificationName: z.string().min(1, "Notification name is required"),
		type: z.literal("teams"),
		webhookUrl: z.url({ message: "Please enter a valid Webhook URL" }),
	}),
	// Telegram notification
	z.object({
		notificationName: z.string().min(1, "Notification name is required"),
		type: z.literal("telegram"),
		address: z.string().min(1, "Chat ID is required").describe("the chat id"),
		accessToken: z.string().min(1, "Bot token is required").describe("the bot token"),
		telegramThreadId: z.union([z.string().regex(/^\d+$/, "Topic ID must be a positive number"), z.literal("")]).optional(),
	}),
	// Pushover notification
	z.object({
		notificationName: z.string().min(1, "Notification name is required"),
		type: z.literal("pushover"),
		address: z.string().min(1, "User key is required").describe("the user key"),
		accessToken: z.string().min(1, "App token is required").describe("the app token"),
	}),
	// Signalgrid notification
	z.object({
		notificationName: z.string().min(1, "Notification name is required"),
		type: z.literal("signalgrid"),
		address: z.string().min(1, "Channel is required").describe("the channel"),
		accessToken: z.string().min(1, "Client key is required").describe("the client key"),
	}),
	// TeamPager notification
	z.object({
		notificationName: z.string().min(1, "Notification name is required"),
		type: z.literal("teampager"),
		webhookUrl: z
			.url({ protocol: /^https$/, message: "Please enter a valid TeamPager webhook URL" })
			.describe("the webhook URL copied from TeamPager"),
		accessToken: z.string().min(1, "Webhook secret is required").describe("the webhook secret"),
	}),
	// Twilio SMS notification
	z.object({
		notificationName: z.string().min(1, "Notification name is required"),
		type: z.literal("twilio"),
		accountSid: z.string().min(1, "Account SID is required"),
		accessToken: z.string().min(1, "Auth token is required").describe("the auth token"),
		phone: z.string().min(1, "Recipient phone number is required").describe("the number to send to"),
		twilioPhoneNumber: z.string().min(1, "Twilio phone number is required").describe("the Twilio number to send from"),
	}),
	// ntfy notification
	z
		.object({
			notificationName: z.string().min(1, "Notification name is required"),
			type: z.literal("ntfy"),
			address: z.url({ message: "Please enter a valid ntfy server URL" }).describe("the server URL"),
			topic: z.string().min(1, "Topic is required"),
			ntfyAuthType: z.enum(NtfyAuthTypes).optional(),
			ntfyUsername: z
				.union([z.string(), z.literal("")])
				.optional()
				.describe("for basic authentication"),
			accessToken: z
				.union([z.string(), z.literal("")])
				.optional()
				.describe("the token for token authentication, or the password for basic authentication"),
		})
		.superRefine(refineNtfyAuth),
]);

const isRequired = (field: z.ZodType): boolean => !field.safeParse(undefined).success;

const describeField = ([name, field]: [string, z.ZodType]): string => {
	if (!field.description) return name;
	return `${name} (${field.description})`;
};

const describeVariant = (variant: z.ZodObject): string => {
	const fields = Object.entries(variant.shape).filter(([name]) => name !== "type" && name !== "notificationName");
	const required = fields.filter(([, field]) => isRequired(field)).map(describeField);
	const optional = fields.filter(([, field]) => !isRequired(field)).map(describeField);
	const type = (variant.shape.type as z.ZodLiteral<string>).value;
	if (optional.length === 0) return `${type} needs ${required.join(", ")}`;
	return `${type} needs ${required.join(", ")} and may take ${optional.join(", ")}`;
};

const channelTypeDescription = `The channel type. Each type has its own fields: ${notificationChannelValidation.options.map(describeVariant).join("; ")}.`;

const channelType = notificationFieldsSchema.shape.type.describe(channelTypeDescription);

export const createNotificationBodyValidation = notificationFieldsSchema
	.partial()
	.required({ type: true, notificationName: true })
	.extend({ type: channelType })
	.meta({ id: "NotificationChannelBody" });

const notificationEditFields = notificationFieldsSchema.partial().extend({ type: channelType, clearAccessToken: z.boolean().optional() });

export const editNotificationBodyValidation = notificationEditFields
	.superRefine(refineSecretClear("accessToken", "clearAccessToken"))
	.meta({ id: "NotificationChannelEditBody" });

export const testNotificationBodyValidation = notificationEditFields
	.extend({ id: z.string().min(1).optional() })
	.superRefine(refineSecretClear("accessToken", "clearAccessToken"))
	.meta({ id: "NotificationChannelTestBody" });

// The send result is the envelope's own success flag: a valid request whose delivery fails is a 200 with success false.
export const testNotificationResponseEnvelope = z.object({
	success: z.boolean(),
	msg: z.string(),
});

export const deleteNotificationParamValidation = z.object({
	id: z.string().min(1, "Notification ID is required"),
});
export const getNotificationByIdParamValidation = z.object({
	id: z.string().min(1, "Notification ID is required"),
});
export const editNotificationParamValidation = z.object({
	id: z.string().min(1, "Notification ID is required"),
});

export const testAllNotificationsBodyValidation = z.object({
	monitorId: z.string().min(1, "Monitor ID is required"),
});

export const sendTestEmailBodyValidation = z.object({
	to: z.string().min(1, "To field is required"),
	systemEmailHost: z.string().optional(),
	systemEmailPort: z.number().optional(),
	systemEmailSecure: z.boolean().default(false),
	systemEmailPool: z.boolean().default(false),
	systemEmailAddress: z.string().optional(),
	systemEmailDisplayName: z.string().optional(),
	systemEmailPassword: z.string().optional(),
	systemEmailUser: z.string().optional(),
	systemEmailConnectionHost: z.union([z.string(), z.literal("")]).optional(),
	systemEmailIgnoreTLS: z.boolean().default(false),
	systemEmailRequireTLS: z.boolean().default(false),
	systemEmailRejectUnauthorized: z.boolean().default(true),
	systemEmailTLSServername: z.union([z.string(), z.literal("")]).optional(),
});

export const updateNotificationsValidation = z
	.object({
		monitorIds: z.array(z.string()).min(1, "At least one monitor ID is required").max(100, "Cannot update more than 100 monitors at once"),
		notificationIds: z.array(z.string()).max(100, "Cannot specify more than 100 notification IDs at once"),
		action: z.enum(["add", "remove", "set"] as const),
	})
	.refine(
		(data) => {
			if (data.action !== "set" && data.notificationIds.length === 0) return false;
			return true;
		},
		{
			message: "Notification IDs cannot be empty unless action is 'set'",
			path: ["notificationIds"],
		}
	);

export const notificationListResponseSchema = z.array(notificationResponseSchema);
