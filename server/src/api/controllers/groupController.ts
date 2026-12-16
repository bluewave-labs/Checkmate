import { RequestHandler } from "express";
import { IGroupsService } from "@/domain/groups/group.service.js";
import { Handler, requireTeamId } from "./controllerUtils.js";
import { groupBodyValidation, groupIdParamValidation } from "@/api/validation/index.js";

export interface IGroupsController {
	createGroup: RequestHandler;
	getGroupById: RequestHandler;
	getGroupsByTeamId: RequestHandler;
	renameGroup: RequestHandler;
	deleteGroup: RequestHandler;
}

class GroupsController implements IGroupsController {
	constructor(private groupsService: IGroupsService) {}

	createGroup: Handler = async (req, res) => {
		const { name } = groupBodyValidation.parse(req.body);
		const teamId = requireTeamId(req.user?.teamId);
		const group = await this.groupsService.createGroup(teamId, name);
		res.json({ success: true, msg: "Group created successfully", data: group });
	};

	getGroupById: Handler = async (req, res) => {
		const teamId = requireTeamId(req.user?.teamId);
		const { id } = groupIdParamValidation.parse(req.params);
		const group = await this.groupsService.getGroup(id, teamId);
		res.json({ success: true, msg: "Group retrieved successfully", data: group });
	};

	getGroupsByTeamId: Handler = async (req, res) => {
		const teamId = requireTeamId(req.user?.teamId);
		const groups = await this.groupsService.getGroupsByTeamId(teamId);
		res.json({ success: true, msg: "Groups retrieved successfully", data: groups });
	};

	renameGroup: Handler = async (req, res) => {
		const teamId = requireTeamId(req.user?.teamId);
		const { id } = groupIdParamValidation.parse(req.params);
		const { name } = groupBodyValidation.parse(req.body);
		const group = await this.groupsService.renameGroup(id, teamId, name);
		res.json({ success: true, msg: "Group updated successfully", data: group });
	};

	deleteGroup: Handler = async (req, res) => {
		const teamId = requireTeamId(req.user?.teamId);
		const { id } = groupIdParamValidation.parse(req.params);
		await this.groupsService.deleteGroup(id, teamId);
		res.json({ success: true, msg: "Group deleted successfully" });
	};
}

export default GroupsController;
