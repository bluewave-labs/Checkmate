import type { Monitor } from "@/domain/monitors/monitor.type.js";
import type { Notification, NotificationCredentials, NotificationEdit, NotificationResponse } from "@/domain/notifications/notification.type.js";
import { notificationFieldsSchema } from "@/domain/notifications/notification.schema.js";
import type { NotificationMessage } from "@/domain/notifications/notification.type.js";
import { IMonitorsRepository } from "@/domain/monitors/monitor.repository.interface.js";
import { INotificationsRepository } from "@/domain/notifications/notification.repository.interface.js";
import { INotificationProvider } from "@/domain/notifications/providers/INotificationProvider.js";
import type { MonitorActionDecision } from "@/worker/worker.interface.js";
import type { ISettingsService } from "@/domain/app-settings/app-settings.service.js";
import { ILogger } from "@/utils/logger/logger.js";
import type { INotificationMessageBuilder } from "@/domain/notifications/notification.message-builder.js";
import type { NotificationChannel } from "@/domain/notifications/notification.type.js";
import { CLIENT_HOST_FALLBACK } from "@/domain/notifications/providers/utils.js";
import type { Check } from "@/domain/checks/check.type.js";
import { toSecretAction } from "@/utils/secretField.js";
import { AppError } from "@/utils/AppError.js";
import { notificationErrors } from "@/domain/notifications/notification.errors.js";

export type NotificationProviderRegistry = Record<NotificationChannel, INotificationProvider>;

export interface INotificationsService {
	createNotification: (notificationData: Partial<Notification>, userId: string, teamId: string) => Promise<NotificationResponse>;
	findById: (id: string, teamId: string) => Promise<NotificationResponse>;
	findNotificationsByTeamId: (teamId: string) => Promise<NotificationResponse[]>;
	mergeWithStored(id: string, teamId: string, edit: NotificationEdit): Promise<Partial<Notification>>;
	updateById(id: string, teamId: string, updateData: Partial<Notification>): Promise<NotificationResponse>;
	deleteById: (id: string, teamId: string) => Promise<NotificationResponse>;
	handleNotifications: (monitor: Monitor, check: Check, decision: MonitorActionDecision) => Promise<boolean>;
	sendTestNotification: (notification: Partial<Notification>) => Promise<boolean>;
	testAllNotifications: (notificationIds: string[]) => Promise<boolean>;
}

const SERVICE_NAME = "NotificationsService";
const NOTIFICATION_FIELDS = notificationFieldsSchema.keyof().options;

const hasValue = (value: string | undefined): boolean => Boolean(value?.trim());

const resolveSecret = (sent: string | undefined, clear: boolean | undefined, stored: string | undefined): string | undefined => {
	const action = toSecretAction(sent, clear);
	if (action === "replace") return sent;
	if (action === "clear") return undefined;
	return stored;
};

const toServerAddress = (url: string | undefined): string | undefined => {
	if (!url || !URL.canParse(url)) return url;
	const { origin, pathname } = new URL(url);
	return `${origin}${pathname.replace(/\/+$/, "")}`;
};

const serverAddress = (notification: Partial<Notification>): string | undefined => {
	if (notification.type === "matrix") return toServerAddress(notification.homeserverUrl);
	if (notification.type === "ntfy") return toServerAddress(notification.address);
	return undefined;
};

export class NotificationsService implements INotificationsService {
	static SERVICE_NAME = SERVICE_NAME;

	private notificationsRepository: INotificationsRepository;
	private monitorsRepository: IMonitorsRepository;
	private providers: NotificationProviderRegistry;
	private settingsService: ISettingsService;
	private logger: ILogger;
	private notificationMessageBuilder: INotificationMessageBuilder;

	constructor({
		notificationsRepository,
		monitorsRepository,
		providers,
		settingsService,
		logger,
		notificationMessageBuilder,
	}: {
		notificationsRepository: INotificationsRepository;
		monitorsRepository: IMonitorsRepository;
		providers: NotificationProviderRegistry;
		settingsService: ISettingsService;
		logger: ILogger;
		notificationMessageBuilder: INotificationMessageBuilder;
	}) {
		this.notificationsRepository = notificationsRepository;
		this.monitorsRepository = monitorsRepository;
		this.providers = providers;
		this.settingsService = settingsService;
		this.logger = logger.child({ service: SERVICE_NAME });
		this.notificationMessageBuilder = notificationMessageBuilder;
	}

	private resolveClientHost = (): string => {
		return this.settingsService.getSettings().clientHost || CLIENT_HOST_FALLBACK;
	};

	private send = async (notification: Notification, notificationMessage: NotificationMessage | undefined): Promise<boolean> => {
		if (!notificationMessage) {
			this.logger.warn("Notification message not provided");
			return false;
		}

		// Route to provider based on notification type
		const provider = this.providers[notification.type];
		if (!provider) {
			this.logger.warn({ type: notification.type }, "Unknown notification type");
			return false;
		}
		return await provider.sendMessage(notification, notificationMessage);
	};

	private findWithCredentials = async (notificationIds: string[]): Promise<Notification[]> => {
		const notifications = await this.notificationsRepository.findNotificationsByIds(notificationIds);
		const credentials = await this.notificationsRepository.findCredentialsByIds(notificationIds);
		const credentialsById = new Map(credentials.map(({ id, ...rest }) => [id, rest]));
		return notifications.map((notification) => ({ ...notification, ...credentialsById.get(notification.id) }));
	};

	private sendNotifications = async (monitor: Monitor, check: Check, decision: MonitorActionDecision) => {
		const notificationIds = monitor.notifications ?? [];
		const notifications = await this.findWithCredentials(notificationIds);
		// Build notification message once for all notifications
		const clientHost = this.resolveClientHost();
		const notificationMessage = this.notificationMessageBuilder.buildMessage(monitor, check, decision, clientHost);

		return await this.sendToAll(notifications, notificationMessage);
	};

	private sendToAll = async (notifications: Notification[], notificationMessage: NotificationMessage | undefined) => {
		const tasks = notifications.map((notification) => this.send(notification, notificationMessage));

		const outcomes = await Promise.all(tasks);
		const succeeded = outcomes.filter(Boolean).length;
		const failed = outcomes.length - succeeded;
		if (failed > 0) {
			this.logger.warn({ succeeded, failed }, "Notification send completed with failures");
		}
		// Return true if all notifications succeeded
		return succeeded === notifications.length;
	};

	handleNotifications = async (monitor: Monitor, check: Check, decision: MonitorActionDecision) => {
		if (decision.transition === null) return false;

		// Send notifications based on decision
		return await this.sendNotifications(monitor, check, decision);
	};

	sendTestNotification = async (notification: Partial<Notification>) => {
		const type = notification.type;
		if (!type) {
			this.logger.warn("Notification type not provided");
			return false;
		}

		const provider = this.providers[type];
		if (!provider) {
			this.logger.warn({ type: notification.type }, "Unknown notification type");
			return false;
		}
		return await provider.sendTestAlert(notification);
	};

	testAllNotifications = async (notificationIds: string[]) => {
		const notifications = await this.findWithCredentials(notificationIds);
		const tasks = notifications.map((notification) =>
			this.sendTestNotification(notification).catch((error: unknown) => {
				this.logger.warn({ err: error, notificationId: notification.id, type: notification.type }, "Test notification failed");
				return false;
			})
		);
		const outcomes = await Promise.all(tasks);
		const succeeded = outcomes.filter(Boolean).length;
		const failed = outcomes.length - succeeded;
		if (failed > 0) {
			return false;
		}
		return true;
	};

	createNotification = async (notificationData: Partial<Notification>, userId: string, teamId: string): Promise<NotificationResponse> => {
		notificationData.userId = userId;
		notificationData.teamId = teamId;
		notificationData.accessTokenSet = hasValue(notificationData.accessToken);
		notificationData.webhookUrlSet = hasValue(notificationData.webhookUrl);
		notificationData.topicSet = hasValue(notificationData.topic);
		return await this.notificationsRepository.create(notificationData);
	};

	findById = async (id: string, teamId: string): Promise<NotificationResponse> => {
		return await this.notificationsRepository.findById(id, teamId);
	};

	findNotificationsByTeamId = async (teamId: string): Promise<NotificationResponse[]> => {
		return await this.notificationsRepository.findByTeamId(teamId);
	};

	private assertCredentialsSentForNewServer = (
		stored: Notification,
		merged: Partial<Notification>,
		credentials: NotificationCredentials | null,
		edit: NotificationEdit
	) => {
		if (serverAddress(stored) === serverAddress(merged)) return;
		const keepsToken = Boolean(credentials?.accessToken) && toSecretAction(edit.accessToken, edit.clearAccessToken) === "keep";
		const keepsTopic = Boolean(credentials?.topic) && toSecretAction(edit.topic, false) === "keep";
		if (!keepsToken && !keepsTopic) return;
		throw new AppError(notificationErrors.credentialsNeededForNewServer, { service: SERVICE_NAME });
	};

	mergeWithStored = async (id: string, teamId: string, edit: NotificationEdit): Promise<Partial<Notification>> => {
		const { clearAccessToken, ...sent } = edit;
		const stored = await this.notificationsRepository.findById(id, teamId);
		if (stored.type !== sent.type) {
			return {
				notificationName: stored.notificationName,
				...sent,
				accessToken: resolveSecret(sent.accessToken, clearAccessToken, undefined),
				webhookUrl: resolveSecret(sent.webhookUrl, false, undefined),
				topic: resolveSecret(sent.topic, false, undefined),
			};
		}
		const credentials = await this.notificationsRepository.findCredentialsById(id, teamId);
		const merged = {
			...stored,
			...sent,
			accessToken: resolveSecret(sent.accessToken, clearAccessToken, credentials?.accessToken),
			webhookUrl: resolveSecret(sent.webhookUrl, false, credentials?.webhookUrl),
			topic: resolveSecret(sent.topic, false, credentials?.topic),
		};
		this.assertCredentialsSentForNewServer(stored, merged, credentials, edit);
		return merged;
	};

	updateById = async (id: string, teamId: string, updateData: Partial<Notification>): Promise<NotificationResponse> => {
		const unsetFields = NOTIFICATION_FIELDS.filter((field) => updateData[field] === undefined);
		const patch = {
			...updateData,
			accessTokenSet: hasValue(updateData.accessToken),
			webhookUrlSet: hasValue(updateData.webhookUrl),
			topicSet: hasValue(updateData.topic),
		};
		return await this.notificationsRepository.updateById(id, teamId, patch, unsetFields);
	};

	deleteById = async (id: string, teamId: string): Promise<NotificationResponse> => {
		await this.monitorsRepository.removeNotificationFromMonitors(id, teamId);
		const deleted = await this.notificationsRepository.deleteById(id, teamId);
		return deleted;
	};
}
