import { afterEach, describe, expect, it, jest } from "@jest/globals";
import mongoose from "mongoose";
import { MonitorModel } from "../../../src/domain/monitors/monitor.model.js";
import MongoMonitorsRepository from "../../../src/domain/monitors/monitor.repository.mongo.js";

describe("team-scoped monitor selection", () => {
	afterEach(() => {
		jest.restoreAllMocks();
	});

	it("matches both the selected monitor IDs and their team before loading monitor details", async () => {
		const repo = new MongoMonitorsRepository();
		const monitorId = new mongoose.Types.ObjectId();
		const teamId = new mongoose.Types.ObjectId();
		const aggregate = jest.spyOn(MonitorModel, "aggregate").mockResolvedValue([]);

		await repo.findByIds([monitorId.toString()], { teamId: teamId.toString() });

		expect(aggregate.mock.calls[0]?.[0]?.[0]).toEqual({ $match: { _id: { $in: [monitorId] }, teamId } });
	});

	it("counts only monitor IDs belonging to the selected team", async () => {
		const repo = new MongoMonitorsRepository();
		const ids = [new mongoose.Types.ObjectId().toString()];
		const teamId = new mongoose.Types.ObjectId().toString();
		const count = jest.spyOn(MonitorModel, "countDocuments").mockResolvedValue(1);

		await expect(repo.countByIdsAndTeamId(ids, teamId)).resolves.toBe(1);
		expect(count).toHaveBeenCalledWith({ _id: { $in: ids }, teamId });
	});
});
