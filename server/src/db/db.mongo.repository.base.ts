import mongoose from "mongoose";
import { AppError, internalError } from "@/utils/AppError.js";
import { MS_PER_DAY } from "@/utils/time.js";

const MONGO_UNAUTHORIZED = 13;
const MONGO_DUPLICATE_KEY = 11000;

export abstract class MongoRepository {
	protected toObjectId = (id: string): mongoose.Types.ObjectId => new mongoose.Types.ObjectId(id);

	protected toObjectIds = (ids: string[]) => ids.map((id) => new mongoose.Types.ObjectId(id));

	protected isDuplicateKeyError = (error: unknown): boolean => {
		if (typeof error !== "object" || error === null) return false;
		if (!("code" in error)) return false;
		return error.code === MONGO_DUPLICATE_KEY;
	};

	protected setCollectionExpireAfterSeconds = async (collectionName: string, seconds: number | null, service: string): Promise<boolean> => {
		const db = mongoose.connection.db;
		if (!db) throw new AppError(internalError, { message: "Database connection is not initialized", service });

		try {
			await db.command({ collMod: collectionName, expireAfterSeconds: seconds ?? "off" });
			return true;
		} catch (error: unknown) {
			if (error instanceof mongoose.mongo.MongoServerError && error.code === MONGO_UNAUTHORIZED) return false;
			throw error;
		}
	};

	protected deleteCreatedBefore = async (collection: mongoose.Collection, cutoffDate: Date, batchDays: number): Promise<number> => {
		// Find the oldest doc that is older than the cutoff
		const oldest = await collection
			.find({ createdAt: { $lt: cutoffDate } })
			.sort({ createdAt: 1 })
			.limit(1)
			.project<{ createdAt?: Date }>({ createdAt: 1 })
			.next();
		if (!oldest?.createdAt) return 0;

		let totalDeleted = 0;
		let batchStart = new Date(oldest.createdAt);
		const batchMs = batchDays * MS_PER_DAY;

		// Delete in chunks of batchDays until we reach cutoff

		while (batchStart < cutoffDate) {
			// Advance startTime by batchMs to get the end of the last batch
			const nextStart = batchStart.getTime() + batchMs;
			const batchEnd = new Date(Math.min(nextStart, cutoffDate.getTime()));
			const result = await collection.deleteMany({ createdAt: { $gte: batchStart, $lt: batchEnd } });
			totalDeleted += result.deletedCount;
			batchStart = batchEnd;
		}
		return totalDeleted;
	};
}
