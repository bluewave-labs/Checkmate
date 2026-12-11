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
	routes: [
		{
			method: "post",
			path: "/",
			handler: "createNotification",
			summary: "Create a notification channel (admin/superadmin)",
			roles: ["admin", "superadmin"],
			body: createNotificationBodyValidation,
			response: notificationResponseSchema,
		},
		{
			method: "post",
			path: "/test/all",
			handler: "testAllNotifications",
			summary: "Send a test alert through every notification channel for the team (admin/superadmin)",
			errors: [notificationErrors.noneConfigured, monitorErrors.notFound],
			roles: ["admin", "superadmin"],
			body: testAllNotificationsBodyValidation,
		},
		{
			method: "post",
			path: "/test",
			handler: "testNotification",
			errors: [notificationErrors.notFound],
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
		},
		{
			method: "get",
			path: "/team",
			handler: "getNotificationsByTeamId",
			summary: "List notification channels for the caller's team",
			response: notificationListResponseSchema,
		},
		{
			method: "get",
			path: "/:id",
			handler: "getNotificationById",
			summary: "Get a notification channel by id",
			errors: [notificationErrors.notFound],
			params: getNotificationByIdParamValidation,
			response: notificationResponseSchema,
		},
		{
			method: "delete",
			path: "/:id",
			handler: "deleteNotification",
			summary: "Delete a notification channel (admin/superadmin)",
			errors: [notificationErrors.notFound],
			roles: ["admin", "superadmin"],
			params: deleteNotificationParamValidation,
		},
		{
			method: "patch",
			path: "/:id",
			handler: "editNotification",
			summary: "Edit a notification channel (admin/superadmin)",
			errors: [notificationErrors.notFound],
			roles: ["admin", "superadmin"],
			params: editNotificationParamValidation,
			body: editNotificationBodyValidation,
			response: notificationResponseSchema,
		},
	],
};
