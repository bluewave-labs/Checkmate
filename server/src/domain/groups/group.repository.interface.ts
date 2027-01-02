import { Group } from "@/domain/groups/group.type.js";

export interface IGroupsRepository {
	// create
	create(teamId: string, name: string): Promise<Group>;
	// read
	findById(groupId: string, teamId: string): Promise<Group>;
	findByTeamId(teamId: string): Promise<Group[]>;
	// update
	updateById(groupId: string, teamId: string, name: string): Promise<Group>;
	// delete
	deleteById(groupId: string, teamId: string): Promise<Group>;
}
