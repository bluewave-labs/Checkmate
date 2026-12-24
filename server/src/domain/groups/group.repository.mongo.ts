import { IGroupsRepository } from "@/domain/groups/group.repository.interface.js";
import { Group } from "@/domain/groups/group.type.js";
import { GroupDocument, GroupModel } from "@/domain/groups/group.model.js";
import { AppError } from "@/utils/AppError.js";
import { toStringId, toDateString } from "@/utils/mongoMappers.js";
import { groupErrors } from "@/domain/groups/group.errors.js";
import { MongoRepository } from "@/db/db.mongo.repository.base.js";

const SERVICE_NAME = "GroupsRepository";

class MongoGroupsRepository extends MongoRepository implements IGroupsRepository {
	static SERVICE_NAME = SERVICE_NAME;

	private toEntity = (doc: GroupDocument): Group => {
		return {
			id: toStringId(doc._id),
			teamId: toStringId(doc.teamId),
			name: doc.name,
			createdAt: toDateString(doc.createdAt),
			updatedAt: toDateString(doc.updatedAt),
		};
	};

	private nameTaken = (name: string) =>
		new AppError(groupErrors.nameTaken, { message: `A group named "${name}" already exists`, service: SERVICE_NAME });

	async create(teamId: string, name: string): Promise<Group> {
		try {
			const group = await GroupModel.create({ teamId, name });
			return this.toEntity(group);
		} catch (error) {
			if (this.isDuplicateKeyError(error)) throw this.nameTaken(name);
			throw error;
		}
	}

	async findById(groupId: string, teamId: string): Promise<Group> {
		const group = await GroupModel.findOne({ _id: groupId, teamId });
		if (!group) {
			throw new AppError(groupErrors.notFound, { service: SERVICE_NAME });
		}
		return this.toEntity(group);
	}

	async findByTeamId(teamId: string): Promise<Group[]> {
		const groups = await GroupModel.find({ teamId }).sort({ name: 1 }).collation({ locale: "en", strength: 2 });
		return groups.map(this.toEntity);
	}

	async updateById(groupId: string, teamId: string, name: string): Promise<Group> {
		try {
			const updatedGroup = await GroupModel.findOneAndUpdate({ _id: groupId, teamId }, { $set: { name } }, { new: true, runValidators: true });
			if (!updatedGroup) {
				throw new AppError(groupErrors.notFound, { service: SERVICE_NAME });
			}
			return this.toEntity(updatedGroup);
		} catch (error) {
			if (this.isDuplicateKeyError(error)) throw this.nameTaken(name);
			throw error;
		}
	}

	async deleteById(groupId: string, teamId: string): Promise<Group> {
		const deletedGroup = await GroupModel.findOneAndDelete({ _id: groupId, teamId });
		if (!deletedGroup) {
			throw new AppError(groupErrors.notFound, { service: SERVICE_NAME });
		}
		return this.toEntity(deletedGroup);
	}
}

export default MongoGroupsRepository;
