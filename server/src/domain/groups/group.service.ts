import { Group } from "@/domain/groups/group.type.js";
import { IGroupsRepository } from "@/domain/groups/group.repository.interface.js";

export interface IGroupsService {
	createGroup(teamId: string, name: string): Promise<Group>;
	getGroup(groupId: string, teamId: string): Promise<Group>;
	getGroupsByTeamId(teamId: string): Promise<Group[]>;
	renameGroup(groupId: string, teamId: string, name: string): Promise<Group>;
	deleteGroup(groupId: string, teamId: string): Promise<Group>;
}

export class GroupsService implements IGroupsService {
	constructor(private groupsRepository: IGroupsRepository) {}

	createGroup = async (teamId: string, name: string): Promise<Group> => {
		return await this.groupsRepository.create(teamId, name);
	};

	getGroup = async (groupId: string, teamId: string): Promise<Group> => {
		return await this.groupsRepository.findById(groupId, teamId);
	};

	getGroupsByTeamId = async (teamId: string): Promise<Group[]> => {
		return await this.groupsRepository.findByTeamId(teamId);
	};

	renameGroup = async (groupId: string, teamId: string, name: string): Promise<Group> => {
		return await this.groupsRepository.updateById(groupId, teamId, name);
	};

	deleteGroup = async (groupId: string, teamId: string): Promise<Group> => {
		return await this.groupsRepository.deleteById(groupId, teamId);
	};
}
