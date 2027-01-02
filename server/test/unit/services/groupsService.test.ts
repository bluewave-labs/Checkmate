import { describe, expect, it, jest } from "@jest/globals";
import { GroupsService } from "../../../src/domain/groups/group.service.ts";
import type { Group } from "../../../src/domain/groups/group.type.ts";

const TEAM_ID = "team-1";
const GROUP_ID = "group-1";

const makeGroup = (overrides?: Partial<Group>): Group => ({
	id: GROUP_ID,
	teamId: TEAM_ID,
	name: "Websites",
	createdAt: "2026-01-01T00:00:00Z",
	updatedAt: "2026-01-01T00:00:00Z",
	...overrides,
});

const setup = () => {
	const groupsRepository = {
		create: jest.fn<() => Promise<Group>>(),
		findById: jest.fn<() => Promise<Group>>(),
		findByTeamId: jest.fn<() => Promise<Group[]>>(),
		updateById: jest.fn<() => Promise<Group>>(),
		deleteById: jest.fn<() => Promise<Group>>(),
	};
	const monitorsRepository = { removeGroupFromMonitors: jest.fn<() => Promise<number>>().mockResolvedValue(0) };
	const service = new GroupsService(groupsRepository as never, monitorsRepository as never);
	return { service, groupsRepository, monitorsRepository };
};

describe("GroupsService", () => {
	it("creates a group for the team", async () => {
		const { service, groupsRepository } = setup();
		const group = makeGroup();
		groupsRepository.create.mockResolvedValue(group);

		const result = await service.createGroup(TEAM_ID, "Websites");

		expect(groupsRepository.create).toHaveBeenCalledWith(TEAM_ID, "Websites");
		expect(result).toBe(group);
	});

	it("gets a group of the team", async () => {
		const { service, groupsRepository } = setup();
		const group = makeGroup();
		groupsRepository.findById.mockResolvedValue(group);

		const result = await service.getGroup(GROUP_ID, TEAM_ID);

		expect(groupsRepository.findById).toHaveBeenCalledWith(GROUP_ID, TEAM_ID);
		expect(result).toBe(group);
	});

	it("lists the team's groups", async () => {
		const { service, groupsRepository } = setup();
		const groups = [makeGroup(), makeGroup({ id: "group-2", name: "Databases" })];
		groupsRepository.findByTeamId.mockResolvedValue(groups);

		const result = await service.getGroupsByTeamId(TEAM_ID);

		expect(groupsRepository.findByTeamId).toHaveBeenCalledWith(TEAM_ID);
		expect(result).toBe(groups);
	});

	it("renames a group of the team", async () => {
		const { service, groupsRepository } = setup();
		const group = makeGroup({ name: "Sites" });
		groupsRepository.updateById.mockResolvedValue(group);

		const result = await service.renameGroup(GROUP_ID, TEAM_ID, "Sites");

		expect(groupsRepository.updateById).toHaveBeenCalledWith(GROUP_ID, TEAM_ID, "Sites");
		expect(result).toBe(group);
	});

	it("takes the group's monitors out of it, then deletes the group", async () => {
		const { service, groupsRepository, monitorsRepository } = setup();
		const group = makeGroup();
		const calls: string[] = [];
		monitorsRepository.removeGroupFromMonitors.mockImplementation(async () => {
			calls.push("removeGroupFromMonitors");
			return 2;
		});
		groupsRepository.deleteById.mockImplementation(async () => {
			calls.push("deleteById");
			return group;
		});

		const result = await service.deleteGroup(GROUP_ID, TEAM_ID);

		expect(monitorsRepository.removeGroupFromMonitors).toHaveBeenCalledWith(GROUP_ID, TEAM_ID);
		expect(groupsRepository.deleteById).toHaveBeenCalledWith(GROUP_ID, TEAM_ID);
		expect(calls).toEqual(["removeGroupFromMonitors", "deleteById"]);
		expect(result).toBe(group);
	});

	it("passes a repository error on", async () => {
		const { service, groupsRepository } = setup();
		groupsRepository.findById.mockRejectedValue(new Error("not found"));

		await expect(service.getGroup(GROUP_ID, TEAM_ID)).rejects.toThrow("not found");
	});
});
