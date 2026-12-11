import type { Notification, NotificationCredentials } from "@/domain/notifications/notification.type.js";

export interface INotificationsRepository {
	// create
	create(notificationData: Partial<Notification>): Promise<Notification>;
	// fetch
	findById(id: string, teamId: string): Promise<Notification>;
	findNotificationsByIds(ids: string[]): Promise<Notification[]>;
	findByTeamId(teamId: string): Promise<Notification[]>;
	findCredentialsById(id: string, teamId: string): Promise<NotificationCredentials | null>;
	findCredentialsByIds(ids: string[]): Promise<({ id: string } & NotificationCredentials)[]>;
	// update
	updateById(id: string, teamId: string, updateData: Partial<Notification>, unsetFields?: (keyof Notification)[]): Promise<Notification>;
	// delete
	deleteById(id: string, teamId: string): Promise<Notification>;
}
