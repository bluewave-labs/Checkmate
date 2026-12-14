import { NotificationModel, type NotificationDocument } from "@/domain/notifications/notification.model.js";
import { INotificationsRepository } from "@/domain/notifications/notification.repository.interface.js";
import type { Notification, NotificationCredentials } from "@/domain/notifications/notification.type.js";
import { AppError, internalError } from "@/utils/AppError.js";
import { toStringId, toDateString } from "@/utils/mongoMappers.js";
import { notificationErrors } from "@/domain/notifications/notification.errors.js";
import { MongoRepository } from "@/db/db.mongo.repository.base.js";
import type { UpdateQuery } from "mongoose";
const SERVICE_NAME = "NotificationsRepository";
const CREDENTIAL_FIELDS = { accessToken: 1, webhookUrl: 1, topic: 1 } as const;

const toCredentials = (doc: Pick<NotificationDocument, "accessToken" | "webhookUrl" | "topic">): NotificationCredentials => ({
	accessToken: doc.accessToken ?? undefined,
	webhookUrl: doc.webhookUrl ?? undefined,
	topic: doc.topic ?? undefined,
});
class MongoNotificationsRepository extends MongoRepository implements INotificationsRepository {
	static SERVICE_NAME = SERVICE_NAME;

	private mapDocuments = (documents: NotificationDocument[]): Notification[] => {
		if (!documents?.length) {
			return [];
		}
		return documents.map((doc) => this.toEntity(doc));
	};

	private toEntity = (doc: NotificationDocument): Notification => {
		return {
			id: toStringId(doc._id),
			userId: toStringId(doc.userId),
			teamId: toStringId(doc.teamId),
			type: doc.type,
			notificationName: doc.notificationName,
			address: doc.address ?? undefined,
			webhookUrlSet: doc.webhookUrlSet ?? false,
			phone: doc.phone ?? undefined,
			homeserverUrl: doc.homeserverUrl ?? undefined,
			roomId: doc.roomId ?? undefined,
			accessTokenSet: doc.accessTokenSet ?? false,
			accountSid: doc.accountSid ?? undefined,
			twilioPhoneNumber: doc.twilioPhoneNumber ?? undefined,
			topicSet: doc.topicSet ?? false,
			ntfyAuthType: doc.ntfyAuthType ?? undefined,
			ntfyUsername: doc.ntfyUsername ?? undefined,
			telegramThreadId: doc.telegramThreadId ?? undefined,
			createdAt: toDateString(doc.createdAt),
			updatedAt: toDateString(doc.updatedAt),
		};
	};

	create = async (notificationData: Partial<Notification>) => {
		const notification = await NotificationModel.create({ ...notificationData });
		if (!notification) {
			throw new AppError(internalError, { message: "Failed to create notification", service: SERVICE_NAME });
		}
		return this.toEntity(notification);
	};

	findById = async (id: string, teamId: string): Promise<Notification> => {
		const notification = await NotificationModel.findOne({
			_id: this.toObjectId(id),
			teamId: this.toObjectId(teamId),
		});
		if (!notification) {
			throw new AppError(notificationErrors.notFound, { service: SERVICE_NAME });
		}
		return this.toEntity(notification);
	};

	findNotificationsByIds = async (ids: string[]) => {
		const mongoIds = this.toObjectIds(ids);
		const documents = await NotificationModel.find({ _id: { $in: mongoIds } });
		return this.mapDocuments(documents);
	};

	findByTeamId = async (teamId: string): Promise<Notification[]> => {
		const documents = await NotificationModel.find({ teamId });
		return this.mapDocuments(documents);
	};

	findCredentialsById = async (id: string, teamId: string): Promise<NotificationCredentials | null> => {
		const doc = await NotificationModel.findOne({ _id: this.toObjectId(id), teamId: this.toObjectId(teamId) }, CREDENTIAL_FIELDS).lean();
		if (!doc) return null;
		return toCredentials(doc);
	};

	findCredentialsByIds = async (ids: string[]): Promise<({ id: string } & NotificationCredentials)[]> => {
		const docs = await NotificationModel.find({ _id: { $in: this.toObjectIds(ids) } }, CREDENTIAL_FIELDS).lean();
		return docs.map((doc) => ({ id: doc._id.toString(), ...toCredentials(doc) }));
	};

	updateById = async (id: string, teamId: string, patch: Partial<Notification>, unsetFields: (keyof Notification)[] = []): Promise<Notification> => {
		const update: UpdateQuery<NotificationDocument> = { $set: patch };
		if (unsetFields.length > 0) {
			update.$unset = Object.fromEntries(unsetFields.map((field) => [field, ""]));
		}
		const notification = await NotificationModel.findOneAndUpdate(
			{
				_id: this.toObjectId(id),
				teamId: this.toObjectId(teamId),
			},
			update,
			{ new: true, runValidators: true }
		);
		if (!notification) {
			throw new AppError(notificationErrors.notFound, { service: SERVICE_NAME });
		}
		return this.toEntity(notification);
	};

	deleteById = async (id: string, teamId: string): Promise<Notification> => {
		const deleted = await NotificationModel.findOneAndDelete({
			_id: this.toObjectId(id),
			teamId: this.toObjectId(teamId),
		});
		if (!deleted) {
			throw new AppError(notificationErrors.notFound, {
				message: "Notification not found or could not be deleted",
				service: SERVICE_NAME,
			});
		}
		return this.toEntity(deleted);
	};
}

export default MongoNotificationsRepository;
