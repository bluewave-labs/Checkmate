import { IUsersRepository } from "@/domain/users/user.repository.interface.js";
import { UserModel, type UserDocument } from "@/domain/users/user.model.js";
import { toUserResponse, type AuthenticatedUser, type User, type UserProfileImage, type UserResponse } from "@/domain/users/user.type.js";
import { GenerateAvatarImage } from "@/utils/imageProcessing.js";
import { AppError, internalError } from "@/utils/AppError.js";
import { toStringId, toDateString, toOptionalDateString } from "@/utils/mongoMappers.js";
import { userErrors } from "@/domain/users/user.errors.js";
import { MongoRepository } from "@/db/db.mongo.repository.base.js";
const SERVICE_NAME = "MongoUsersRepository";

class MongoUsersRepository extends MongoRepository implements IUsersRepository {
	static SERVICE_NAME = SERVICE_NAME;

	private mapProfileImage = (image?: (UserProfileImage & { data?: Buffer }) | null) => {
		if (!image) {
			return undefined;
		}
		return {
			data: image.data,
			contentType: image.contentType,
		};
	};

	private toEntity = (doc: UserDocument): User => {
		return {
			id: toStringId(doc._id),
			firstName: doc.firstName,
			lastName: doc.lastName,
			email: doc.email,
			password: doc.password,
			avatarImage: doc.avatarImage ?? undefined,
			profileImage: this.mapProfileImage(doc.profileImage),
			isActive: doc.isActive ?? false,
			isVerified: doc.isVerified ?? false,
			role: doc.role ?? [],
			teamId: toStringId(doc.teamId),
			checkTTL: doc.checkTTL ?? undefined,
			whatsNewSeen: doc.whatsNewSeen ?? undefined,
			notificationsSeenAt: toOptionalDateString(doc.notificationsSeenAt),
			passwordChangedAt: toOptionalDateString(doc.passwordChangedAt),
			createdAt: toDateString(doc.createdAt),
			updatedAt: toDateString(doc.updatedAt),
		};
	};

	private toResponse = (doc: UserDocument): UserResponse => toUserResponse(this.toEntity(doc));

	create = async (user: Partial<User>, imageFile: Express.Multer.File | null) => {
		if (imageFile) {
			// 1.  Save the full size image
			user.profileImage = {
				data: imageFile.buffer,
				contentType: imageFile.mimetype,
			};

			// 2.  Get the avatar sized image
			const avatar = await GenerateAvatarImage(imageFile);
			user.avatarImage = avatar;
		}

		const newUser = new UserModel(user);
		await newUser.save();
		const sanitizedUser = await UserModel.findOne({ _id: newUser._id }).select("-password").select("-profileImage");
		if (!sanitizedUser) {
			throw new AppError(internalError, { message: "Failed to create user", service: SERVICE_NAME });
		}
		return this.toResponse(sanitizedUser);
	};

	findByEmailOrNull = async (email: string) => {
		const user = await UserModel.findOne({ email: email }).select("-profileImage");
		return user ? this.toEntity(user) : null;
	};

	findByEmail = async (email: string) => {
		const user = await this.findByEmailOrNull(email);
		if (!user) {
			throw new AppError(userErrors.notFound, { service: SERVICE_NAME });
		}
		return user;
	};

	findById = async (id: string) => {
		const user = await UserModel.findById(id).select("-password").select("-profileImage");
		if (!user) {
			throw new AppError(userErrors.notFound, { service: SERVICE_NAME });
		}

		return this.toResponse(user);
	};

	findAuthenticatedUser = async (id: string): Promise<AuthenticatedUser | null> => {
		const user = await UserModel.findById(id, { teamId: 1, role: 1, email: 1, firstName: 1, lastName: 1, passwordChangedAt: 1 }).lean();
		if (!user) return null;
		return {
			id: toStringId(user._id),
			teamId: toStringId(user.teamId),
			role: user.role ?? [],
			email: user.email,
			firstName: user.firstName,
			lastName: user.lastName,
			passwordChangedAt: toOptionalDateString(user.passwordChangedAt),
		};
	};

	findAll = async () => {
		const users = await UserModel.find().select("-password").select("-profileImage");
		return users.map((doc) => this.toResponse(doc));
	};

	updateById = async (
		id: string,
		patch: Partial<User & { deleteProfileImage?: boolean }>,
		file?: Express.Multer.File | null
	): Promise<UserResponse> => {
		const candidateUser = { ...patch };
		let unsetFields: Record<string, 1> | undefined;

		if (candidateUser.deleteProfileImage === true) {
			unsetFields = { profileImage: 1, avatarImage: 1 };
		} else if (file) {
			// 1.  Save the full size image
			candidateUser.profileImage = {
				data: file.buffer,
				contentType: file.mimetype,
			};

			// 2.  Get the avatar sized image
			const avatar = await GenerateAvatarImage(file);
			candidateUser.avatarImage = avatar;
		}

		delete candidateUser.deleteProfileImage;

		const updateQuery: Record<string, unknown> = { $set: candidateUser };
		if (unsetFields) {
			updateQuery.$unset = unsetFields;
		}

		const updatedUser = await UserModel.findOneAndUpdate({ _id: id }, updateQuery, { new: true }).select("-password").select("-profileImage");
		if (!updatedUser) {
			throw new AppError(userErrors.notFound, { service: SERVICE_NAME });
		}
		return this.toResponse(updatedUser);
	};

	deleteById = async (id: string) => {
		const deletedUser = await UserModel.findByIdAndDelete(id);
		if (!deletedUser) {
			throw new AppError(userErrors.notFound, { service: SERVICE_NAME });
		}
		return this.toEntity(deletedUser);
	};

	findIdInTeam = async (userId: string, teamId: string): Promise<string | null> => {
		const user = await UserModel.findOne({ _id: userId, teamId }, { _id: 1 }).lean();
		return user ? toStringId(user._id) : null;
	};

	findSuperAdminIdByTeamId = async (teamId: string): Promise<string | null> => {
		const user = await UserModel.findOne({ teamId, role: "superadmin" }, { _id: 1 }).lean();
		return user ? toStringId(user._id) : null;
	};

	findSuperAdmin = async () => {
		const superAdmin = await UserModel.findOne({ role: "superadmin" });
		if (superAdmin !== null) {
			return true;
		}
		return false;
	};
}

export default MongoUsersRepository;
