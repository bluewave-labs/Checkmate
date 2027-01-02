import { INotificationController } from "@/api/controllers/notificationController.js";
import { RouteTable } from "@/api/routes/defineRoutes.js";
import { json } from "@/api/routes/openapiHelpers.js";
import {
	createNotificationBodyValidation,
	editNotificationBodyValidation,
	deleteNotificationParamValidation,
	editNotificationParamValidation,
	getNotificationByIdParamValidation,
	notificationListResponseSchema,
	testAllNotificationsBodyValidation,
	testNotificationBodyValidation,
	testNotificationResponseEnvelope,
} from "@/api/validation/notificationValidation.js";
import { notificationResponseSchema } from "@/domain/notifications/notification.schema.js";
import { monitorErrors } from "@/domain/monitors/monitor.errors.js";
import { notificationErrors } from "@/domain/notifications/notification.errors.js";

export const notificationRoutes: RouteTable<INotificationController> = {
	prefix: "/notifications",
	tag: "notifications",
	auth: "jwt",
	apiKey: true,
	routes: [
		{
			method: "post",
			path: "/",
			handler: "createNotification",
			summary: "Create a notification channel (admin/superadmin)",
			roles: ["admin", "superadmin"],
			body: createNotificationBodyValidation,
			response: notificationResponseSchema,
			mcp: {
				name: "create_notification_channel",
				description:
					"Create a notification channel. type and notificationName are required. The type field lists the fields each type needs; send only those. Credentials cannot be read back afterwards.",
			},
		},
		{
			method: "post",
			path: "/test/all",
			handler: "testAllNotifications",
			summary: "Send a test alert through every notification channel for the team (admin/superadmin)",
			errors: [notificationErrors.noneConfigured, monitorErrors.notFound],
			roles: ["admin", "superadmin"],
			body: testAllNotificationsBodyValidation,
			mcp: {
				name: "test_monitor_notifications",
				description:
					"Send a test alert through every notification channel attached to a monitor. This sends real messages. Needs a monitorId from list_monitors.",
			},
		},
		{
			method: "post",
			path: "/test",
			handler: "testNotification",
			errors: [notificationErrors.notFound, notificationErrors.credentialsNeededForNewServer],
			summary: "Send a test alert through a single notification channel (admin/superadmin)",
			roles: ["admin", "superadmin"],
			body: testNotificationBodyValidation,
			spec: (d) => ({
				...d,
				responses: {
					...d.responses,
					"200": {
						description: "Send result",
						content: json(testNotificationResponseEnvelope, { success: true, msg: "Notification sent successfully" }),
					},
				},
			}),
			mcp: {
				name: "test_notification_channel",
				description:
					"Send a test alert through one notification channel. This sends a real message. To test a saved channel send its id and type; anything left out, credentials included, comes from the saved channel. A different Matrix or ntfy server needs its credentials sent too. To test settings that are not saved, leave id out and send the whole channel as for create_notification_channel.",
			},
		},
		{
			method: "get",
			path: "/team",
			handler: "getNotificationsByTeamId",
			summary: "List notification channels for the caller's team",
			response: notificationListResponseSchema,
			mcp: {
				name: "list_notification_channels",
				description:
					"List the team's notification channels: id, name, type and settings. Credentials are never returned; accessTokenSet, webhookUrlSet and topicSet say whether one is stored. Use the ids with create_monitor, edit_monitor or update_monitor_notifications.",
			},
		},
		{
			method: "get",
			path: "/:id",
			handler: "getNotificationById",
			summary: "Get a notification channel by id",
			errors: [notificationErrors.notFound],
			params: getNotificationByIdParamValidation,
			response: notificationResponseSchema,
			mcp: {
				name: "get_notification_channel",
				description: "Get one notification channel. Needs an id from list_notification_channels. Credentials are never returned.",
			},
		},
		{
			method: "delete",
			path: "/:id",
			handler: "deleteNotification",
			summary: "Delete a notification channel (admin/superadmin)",
			errors: [notificationErrors.notFound],
			roles: ["admin", "superadmin"],
			params: deleteNotificationParamValidation,
			mcp: {
				name: "delete_notification_channel",
				description:
					"Delete a notification channel and detach it from every monitor that uses it. This cannot be undone. Needs an id from list_notification_channels.",
			},
		},
		{
			method: "patch",
			path: "/:id",
			handler: "editNotification",
			summary: "Edit a notification channel (admin/superadmin)",
			errors: [notificationErrors.notFound, notificationErrors.credentialsNeededForNewServer],
			roles: ["admin", "superadmin"],
			params: editNotificationParamValidation,
			body: editNotificationBodyValidation,
			response: notificationResponseSchema,
			mcp: {
				name: "edit_notification_channel",
				description:
					"Change a notification channel. Needs its id and its type from list_notification_channels. Send only the fields to change; the rest keep their values, and a credential that is left out or empty is kept. Changing the server of a Matrix or ntfy channel needs its access token and topic sent again. Sending a different type replaces the channel: its old settings are removed and the new type's fields must all be sent. clearAccessToken removes an ntfy channel's access token.",
			},
		},
	],
};
