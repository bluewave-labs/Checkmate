import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { MonitorModel } from "../../src/domain/monitors/monitor.model.ts";
import { GroupModel } from "../../src/domain/groups/group.model.ts";
import { MonitorStatsModel } from "../../src/domain/monitor-stats/monitor-stats.model.ts";
import MongoMonitorsRepository from "../../src/domain/monitors/monitor.repository.mongo.ts";
import { monitorErrors } from "../../src/domain/monitors/monitor.errors.ts";
import type { Monitor } from "../../src/domain/monitors/monitor.type.ts";

let mongod: MongoMemoryServer;

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
	await MonitorModel.init();
}, 120_000);

afterAll(async () => {
	await mongoose.disconnect();
	await mongod.stop();
});

beforeEach(async () => {
	await MonitorModel.deleteMany({});
	await MonitorStatsModel.deleteMany({});
});

const seedMonitor = (teamId: mongoose.Types.ObjectId, name: string, tags: mongoose.Types.ObjectId[]) =>
	MonitorModel.create({
		userId: new mongoose.Types.ObjectId(),
		teamId,
		name,
		type: "http",
		url: "https://example.com",
		tags,
	});

const makeSnapshot = (id: string, dayOfMonth: number) => ({
	id,
	status: true,
	responseTime: 100,
	createdAt: new Date(2026, 7, dayOfMonth),
});

const seedMonitorWithChecks = (teamId: mongoose.Types.ObjectId, name: string, type: string, snapshotIds: string[]) =>
	MonitorModel.create({
		userId: new mongoose.Types.ObjectId(),
		teamId,
		name,
		type,
		url: "https://example.com",
		recentChecks: snapshotIds.map((id, i) => makeSnapshot(id, i + 1)),
	});

describe("MongoMonitorsRepository", () => {
	describe("tag filtering", () => {
		it("matches ObjectId tag references when filters arrive as query strings", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();
			const selectedTagId = new mongoose.Types.ObjectId();
			const otherTagId = new mongoose.Types.ObjectId();

			await seedMonitor(teamId, "selected", [selectedTagId]);
			await seedMonitor(teamId, "not-selected", [otherTagId]);
			await seedMonitor(new mongoose.Types.ObjectId(), "other-team", [selectedTagId]);

			const tags = selectedTagId.toString();
			const monitors = await repo.findByTeamIdWithStats(teamId.toString(), { tags });
			const summary = await repo.findMonitorsSummaryByTeamId(teamId.toString(), { tags });

			expect(monitors.map((monitor) => monitor.name)).toEqual(["selected"]);
			expect(summary.totalMonitors).toBe(1);
		});
	});

	describe("name search", () => {
		it("matches regex metacharacters in the search literally", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();

			await seedMonitor(teamId, "c++ service", []);
			await seedMonitor(teamId, "cpp service", []);

			const monitors = await repo.findByTeamIdWithStats(teamId.toString(), { filter: "c++", field: "name" });
			const summary = await repo.findMonitorsSummaryByTeamId(teamId.toString(), { filter: "c++", field: "name" });

			expect(monitors.map((monitor) => monitor.name)).toEqual(["c++ service"]);
			expect(summary.totalMonitors).toBe(1);
		});

		it("does not fail on a search that is not a valid regular expression", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();

			await seedMonitor(teamId, "worker (eu)", []);

			const monitors = await repo.findByTeamIdWithStats(teamId.toString(), { filter: "(eu", field: "name" });

			expect(monitors.map((monitor) => monitor.name)).toEqual(["worker (eu)"]);
		});

		it("does not treat a dot in the search as a wildcard", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();

			await seedMonitor(teamId, "api.v1", []);
			await seedMonitor(teamId, "api-v1", []);

			const monitors = await repo.findByTeamIdWithStats(teamId.toString(), { filter: "api.v1", field: "name" });

			expect(monitors.map((monitor) => monitor.name)).toEqual(["api.v1"]);
		});

		it("searches name and URL, newest first, when no field is given", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();
			const base = { userId: new mongoose.Types.ObjectId(), teamId, type: "http", url: "https://example.com" };

			await MonitorModel.create([
				{ ...base, name: "Payments", url: "https://example.com/checkout", createdAt: new Date(2026, 7, 1) },
				{ ...base, name: "Checkout API", createdAt: new Date(2026, 7, 2) },
				{ ...base, name: "Marketing Site", createdAt: new Date(2026, 7, 3) },
			]);

			const monitors = await repo.findByTeamId(teamId.toString(), { filter: "checkout" });

			expect(monitors.map((monitor) => monitor.name)).toEqual(["Checkout API", "Payments"]);
		});

		it("returns nothing when no monitor matches and no field is given", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();

			await seedMonitor(teamId, "Marketing Site", []);

			await expect(repo.findByTeamId(teamId.toString(), { filter: "no-such-monitor" })).resolves.toEqual([]);
		});
	});

	describe("tag and notification cleanup", () => {
		it("removes a tag only from the given team's monitors", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();
			const otherTeamId = new mongoose.Types.ObjectId();
			const tagId = new mongoose.Types.ObjectId();

			await seedMonitor(teamId, "own", [tagId]);
			await seedMonitor(otherTeamId, "other-team", [tagId]);

			await repo.removeTagFromMonitors(tagId.toString(), teamId.toString());

			const own = await MonitorModel.findOne({ name: "own" }).lean();
			const other = await MonitorModel.findOne({ name: "other-team" }).lean();
			expect(own?.tags).toEqual([]);
			expect(other?.tags?.map(String)).toEqual([tagId.toString()]);
		});

		it("removes a notification only from the given team's monitors", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();
			const otherTeamId = new mongoose.Types.ObjectId();
			const notificationId = new mongoose.Types.ObjectId();
			const seed = (team: mongoose.Types.ObjectId, name: string) =>
				MonitorModel.create({
					userId: new mongoose.Types.ObjectId(),
					teamId: team,
					name,
					type: "http",
					url: "https://example.com",
					notifications: [notificationId],
				});

			await seed(teamId, "own");
			await seed(otherTeamId, "other-team");

			await repo.removeNotificationFromMonitors(notificationId.toString(), teamId.toString());

			const own = await MonitorModel.findOne({ name: "own" }).lean();
			const other = await MonitorModel.findOne({ name: "other-team" }).lean();
			expect(own?.notifications).toEqual([]);
			expect(other?.notifications?.map(String)).toEqual([notificationId.toString()]);
		});
	});

	describe("team scope", () => {
		const setup = async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();
			const otherTeamId = new mongoose.Types.ObjectId();
			const own = await seedMonitor(teamId, "own", []);
			const other = await seedMonitor(otherTeamId, "other-team", []);
			const ids = [own._id.toString(), other._id.toString()];
			return { repo, teamId: teamId.toString(), ids, own, other };
		};

		it("findByIds with a team returns only that team's monitors", async () => {
			const { repo, teamId, ids } = await setup();

			const monitors = await repo.findByIds(ids, { teamId });

			expect(monitors.map((monitor) => monitor.name)).toEqual(["own"]);
		});

		it("findByIds without the team option returns monitors of every team", async () => {
			const { repo, ids } = await setup();

			const monitors = await repo.findByIds(ids, { recentChecks: "none" });

			expect(monitors.map((monitor) => monitor.name).sort()).toEqual(["other-team", "own"]);
		});

		it("findByIds returns nothing when a team is asked for and is undefined", async () => {
			const { repo, ids } = await setup();

			const monitors = await repo.findByIds(ids, { teamId: undefined });

			expect(monitors).toEqual([]);
		});

		it("countByIdsAndTeamId counts only the team's monitors", async () => {
			const { repo, teamId, ids } = await setup();

			await expect(repo.countByIdsAndTeamId(ids, teamId)).resolves.toBe(1);
		});

		it("countByIdsAndTeamId returns 0 for another team's monitor and for an unknown id", async () => {
			const { repo, teamId, other } = await setup();
			const unknownId = new mongoose.Types.ObjectId().toString();

			await expect(repo.countByIdsAndTeamId([other._id.toString(), unknownId], teamId)).resolves.toBe(0);
		});

		it("countByIdsAndTeamId matches an id written in uppercase", async () => {
			const { repo, teamId, own } = await setup();

			await expect(repo.countByIdsAndTeamId([own._id.toString().toUpperCase()], teamId)).resolves.toBe(1);
		});
	});

	describe("groups", () => {
		const seedGroup = (teamId: mongoose.Types.ObjectId, name: string) => GroupModel.create({ teamId, name });

		const seedIn = (teamId: mongoose.Types.ObjectId, name: string, groupId: mongoose.Types.ObjectId | null, status = "up", type = "http") =>
			MonitorModel.create({
				userId: new mongoose.Types.ObjectId(),
				teamId,
				name,
				type,
				url: "https://example.com",
				status,
				groupId,
			});

		const setup = async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();
			const otherTeamId = new mongoose.Types.ObjectId();
			const websites = await seedGroup(teamId, "Websites");
			const vms = await seedGroup(teamId, "VMs");
			const apps = await seedGroup(teamId, "apps");
			await seedGroup(teamId, "Empty");
			const otherTeams = await seedGroup(otherTeamId, "Websites");
			await seedIn(teamId, "site-up", websites._id);
			await seedIn(teamId, "site-down", websites._id, "down");
			await seedIn(teamId, "vm", vms._id, "breached", "hardware");
			await seedIn(teamId, "app", apps._id, "paused");
			await seedIn(teamId, "no-group", null, "down");
			await seedIn(otherTeamId, "other-team", otherTeams._id);
			await MonitorModel.collection.insertOne({
				userId: new mongoose.Types.ObjectId(),
				teamId,
				name: "before-the-field",
				type: "http",
				url: "https://example.com",
				status: "initializing",
				isActive: true,
			});
			const ids = { websites: websites._id.toString(), vms: vms._id.toString(), apps: apps._id.toString(), otherTeams: otherTeams._id.toString() };
			const namesOf = async (group?: string) => {
				const monitors = await repo.findByTeamId(teamId.toString(), { group });
				return monitors.map((monitor) => monitor.name).sort();
			};
			return { repo, teamId: teamId.toString(), otherTeamId: otherTeamId.toString(), ids, namesOf };
		};

		const zeroCounts = {
			totalMonitors: 0,
			upMonitors: 0,
			downMonitors: 0,
			pausedMonitors: 0,
			initializingMonitors: 0,
			maintenanceMonitors: 0,
			breachedMonitors: 0,
		};

		beforeEach(async () => {
			await GroupModel.deleteMany({});
		});

		describe("the monitor entity", () => {
			it("carries the group's id as a string, and null without one", async () => {
				const { repo, teamId, ids } = await setup();

				const monitors = await repo.findByTeamId(teamId, {});
				const groupIdOf = (name: string) => monitors.find((monitor) => monitor.name === name)?.groupId;

				expect(groupIdOf("site-up")).toBe(ids.websites);
				expect(groupIdOf("no-group")).toBeNull();
				expect(groupIdOf("before-the-field")).toBeNull();
			});
		});

		describe("the group filter", () => {
			it("returns only the group's monitors", async () => {
				const { namesOf, ids } = await setup();

				expect(await namesOf(ids.websites)).toEqual(["site-down", "site-up"]);
			});

			it("returns nothing for another team's group", async () => {
				const { namesOf, ids } = await setup();

				expect(await namesOf(ids.otherTeams)).toEqual([]);
			});

			it("returns nothing for an id that is no group", async () => {
				const { namesOf } = await setup();

				expect(await namesOf(new mongoose.Types.ObjectId().toString())).toEqual([]);
			});

			it("returns monitors in no group for an empty value, including monitors without the field", async () => {
				const { namesOf } = await setup();

				expect(await namesOf("")).toEqual(["before-the-field", "no-group"]);
			});

			it("returns every monitor of the team when no group is given", async () => {
				const { namesOf } = await setup();

				expect(await namesOf()).toEqual(["app", "before-the-field", "no-group", "site-down", "site-up", "vm"]);
			});

			it("applies to the count", async () => {
				const { repo, teamId, ids } = await setup();

				await expect(repo.findMonitorCountByTeamIdAndType(teamId, { group: ids.websites })).resolves.toBe(2);
				await expect(repo.findMonitorCountByTeamIdAndType(teamId, { group: "" })).resolves.toBe(2);
			});

			it("applies to the summary", async () => {
				const { repo, teamId, ids } = await setup();

				const summary = await repo.findMonitorsSummaryByTeamId(teamId, { group: ids.websites });

				expect(summary).toMatchObject({ totalMonitors: 2, upMonitors: 1, downMonitors: 1 });
			});

			it("applies to the paginated list with stats", async () => {
				const { repo, teamId, ids } = await setup();

				const monitors = await repo.findByTeamIdWithStats(teamId, { group: ids.vms, page: 0, rowsPerPage: 10 });

				expect(monitors.map((monitor) => monitor.name)).toEqual(["vm"]);
			});

			it("combines with the type filter", async () => {
				const { repo, teamId, ids } = await setup();

				const monitors = await repo.findByTeamId(teamId, { group: ids.websites, type: "ping" });

				expect(monitors).toEqual([]);
			});
		});

		describe("group summaries", () => {
			it("returns an entry for each group in use with its id and name, ordered by name ignoring case, ungrouped last", async () => {
				const { repo, teamId, ids } = await setup();

				const summaries = await repo.findGroupSummariesByTeamId(teamId, {});

				expect(summaries.map((summary) => [summary.groupName, summary.groupId])).toEqual([
					["apps", ids.apps],
					["VMs", ids.vms],
					["Websites", ids.websites],
					[null, null],
				]);
			});

			it("leaves out a group with no monitors", async () => {
				const { repo, teamId } = await setup();

				const summaries = await repo.findGroupSummariesByTeamId(teamId, {});

				expect(summaries.map((summary) => summary.groupName)).not.toContain("Empty");
			});

			it("counts each group's monitors by status", async () => {
				const { repo, teamId, ids } = await setup();

				const summaries = await repo.findGroupSummariesByTeamId(teamId, {});

				expect(summaries).toEqual([
					{ ...zeroCounts, groupId: ids.apps, groupName: "apps", totalMonitors: 1, pausedMonitors: 1 },
					{ ...zeroCounts, groupId: ids.vms, groupName: "VMs", totalMonitors: 1, breachedMonitors: 1 },
					{ ...zeroCounts, groupId: ids.websites, groupName: "Websites", totalMonitors: 2, upMonitors: 1, downMonitors: 1 },
					{ ...zeroCounts, groupId: null, groupName: null, totalMonitors: 2, downMonitors: 1, initializingMonitors: 1 },
				]);
			});

			it("does not include another team's groups", async () => {
				const { repo, otherTeamId, ids } = await setup();

				const summaries = await repo.findGroupSummariesByTeamId(otherTeamId, {});

				expect(summaries).toEqual([{ ...zeroCounts, groupId: ids.otherTeams, groupName: "Websites", totalMonitors: 1, upMonitors: 1 }]);
			});

			it("narrows the entries and their counts by type", async () => {
				const { repo, teamId, ids } = await setup();

				const summaries = await repo.findGroupSummariesByTeamId(teamId, { type: "hardware" });

				expect(summaries).toEqual([{ ...zeroCounts, groupId: ids.vms, groupName: "VMs", totalMonitors: 1, breachedMonitors: 1 }]);
			});

			it("narrows the entries and their counts by a search on the name", async () => {
				const { repo, teamId, ids } = await setup();

				const summaries = await repo.findGroupSummariesByTeamId(teamId, { filter: "site", field: "name" });

				expect(summaries).toEqual([
					{ ...zeroCounts, groupId: ids.websites, groupName: "Websites", totalMonitors: 2, upMonitors: 1, downMonitors: 1 },
				]);
			});

			it("narrows the entries and their counts by a status filter", async () => {
				const { repo, teamId, ids } = await setup();

				const summaries = await repo.findGroupSummariesByTeamId(teamId, { filter: "down", field: "status" });

				expect(summaries).toEqual([
					{ ...zeroCounts, groupId: ids.websites, groupName: "Websites", totalMonitors: 1, downMonitors: 1 },
					{ ...zeroCounts, groupId: null, groupName: null, totalMonitors: 1, downMonitors: 1 },
				]);
			});

			it("narrows the entries by tag", async () => {
				const { repo, teamId } = await setup();
				const tagId = new mongoose.Types.ObjectId();
				await MonitorModel.updateOne({ name: "site-up" }, { $set: { tags: [tagId] } });

				const summaries = await repo.findGroupSummariesByTeamId(teamId, { tags: tagId.toString() });

				expect(summaries.map((summary) => summary.groupName)).toEqual(["Websites"]);
			});

			it("returns an empty list for a team with no monitors", async () => {
				const repo = new MongoMonitorsRepository();

				await expect(repo.findGroupSummariesByTeamId(new mongoose.Types.ObjectId().toString(), {})).resolves.toEqual([]);
			});

			it("returns only the ungrouped entry for a team that uses no groups", async () => {
				const repo = new MongoMonitorsRepository();
				const teamId = new mongoose.Types.ObjectId();
				await seedIn(teamId, "one", null);
				await seedIn(teamId, "two", null, "down");

				const summaries = await repo.findGroupSummariesByTeamId(teamId.toString(), {});

				expect(summaries).toEqual([{ ...zeroCounts, groupId: null, groupName: null, totalMonitors: 2, upMonitors: 1, downMonitors: 1 }]);
			});

			it("adds up to the team's summary, which shares its counts", async () => {
				const { repo, teamId } = await setup();

				const summaries = await repo.findGroupSummariesByTeamId(teamId, {});
				const teamSummary = await repo.findMonitorsSummaryByTeamId(teamId, {});

				for (const key of Object.keys(zeroCounts) as (keyof typeof zeroCounts)[]) {
					const total = summaries.reduce((sum, summary) => sum + summary[key], 0);
					expect(total).toBe(teamSummary[key]);
				}
				expect(teamSummary.totalMonitors).toBe(6);
			});
		});

		describe("removeGroupFromMonitors", () => {
			it("takes the team's monitors out of the group and returns how many", async () => {
				const { repo, teamId, ids, namesOf } = await setup();

				const removed = await repo.removeGroupFromMonitors(ids.websites, teamId);

				expect(removed).toBe(2);
				expect(await namesOf(ids.websites)).toEqual([]);
				expect(await namesOf("")).toEqual(["before-the-field", "no-group", "site-down", "site-up"]);
			});

			it("leaves other groups and another team's group of the same name alone", async () => {
				const { repo, teamId, otherTeamId, ids, namesOf } = await setup();

				await repo.removeGroupFromMonitors(ids.websites, teamId);

				expect(await namesOf(ids.vms)).toEqual(["vm"]);
				const otherTeams = await repo.findByTeamId(otherTeamId, { group: ids.otherTeams });
				expect(otherTeams.map((monitor) => monitor.name)).toEqual(["other-team"]);
			});

			it("does not touch a group when called for a team that does not own it", async () => {
				const { repo, otherTeamId, ids, namesOf } = await setup();

				const removed = await repo.removeGroupFromMonitors(ids.websites, otherTeamId);

				expect(removed).toBe(0);
				expect(await namesOf(ids.websites)).toEqual(["site-down", "site-up"]);
			});

			it("returns 0 when called again", async () => {
				const { repo, teamId, ids } = await setup();
				await repo.removeGroupFromMonitors(ids.websites, teamId);

				await expect(repo.removeGroupFromMonitors(ids.websites, teamId)).resolves.toBe(0);
			});
		});
	});

	describe("sorting", () => {
		it("uses creation time as the fallback for equal primary values", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();
			const createMonitor = (name: string, type: string, status: string, createdAt: Date) =>
				MonitorModel.create({
					userId: new mongoose.Types.ObjectId(),
					teamId,
					name,
					type,
					status,
					url: "https://example.com",
					createdAt,
				});

			await createMonitor("newer-up", "hardware", "up", new Date("2026-03-01T00:00:00.000Z"));
			await createMonitor("down", "http", "down", new Date("2026-04-01T00:00:00.000Z"));
			await createMonitor("older-up", "pagespeed", "up", new Date("2026-01-01T00:00:00.000Z"));
			await createMonitor("middle-up", "docker", "up", new Date("2026-02-01T00:00:00.000Z"));

			const ascending = await repo.findByTeamIdWithStats(teamId.toString(), { field: "status", order: "asc" });
			const descending = await repo.findByTeamIdWithStats(teamId.toString(), { field: "status", order: "desc" });

			expect(ascending.map((monitor) => monitor.name)).toEqual(["down", "older-up", "middle-up", "newer-up"]);
			expect(descending.map((monitor) => monitor.name)).toEqual(["older-up", "middle-up", "newer-up", "down"]);
		});
	});

	describe("findByIds recentChecks modes", () => {
		const seedFixtures = async () => {
			const teamId = new mongoose.Types.ObjectId();
			const hardware = await seedMonitorWithChecks(teamId, "hw", "hardware", ["hw-1", "hw-2", "hw-3"]);
			const http = await seedMonitorWithChecks(teamId, "web", "http", ["web-1", "web-2"]);
			return { ids: [hardware._id.toString(), http._id.toString()] };
		};

		const checksByName = (monitors: Awaited<ReturnType<MongoMonitorsRepository["findByIds"]>>) =>
			Object.fromEntries(monitors.map((monitor) => [monitor.name, monitor.recentChecks.map((check) => check.id)]));

		it("returns full recentChecks by default and for mode 'all'", async () => {
			const repo = new MongoMonitorsRepository();
			const { ids } = await seedFixtures();

			const byDefault = await repo.findByIds(ids);
			const byAll = await repo.findByIds(ids, { recentChecks: "all" });

			for (const monitors of [byDefault, byAll]) {
				expect(checksByName(monitors)).toEqual({ hw: ["hw-1", "hw-2", "hw-3"], web: ["web-1", "web-2"] });
			}
		});

		it("strips recentChecks for mode 'none'", async () => {
			const repo = new MongoMonitorsRepository();
			const { ids } = await seedFixtures();

			const monitors = await repo.findByIds(ids, { recentChecks: "none" });

			expect(checksByName(monitors)).toEqual({ hw: [], web: [] });
		});

		it("keeps only the newest snapshot for hardware monitors in 'latestHardware' mode", async () => {
			const repo = new MongoMonitorsRepository();
			const { ids } = await seedFixtures();

			const monitors = await repo.findByIds(ids, { recentChecks: "latestHardware" });

			expect(checksByName(monitors)).toEqual({ hw: ["hw-3"], web: [] });
		});

		it("returns an empty array in 'latestHardware' mode for a hardware monitor with no recentChecks field at all", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();
			const hardware = await seedMonitorWithChecks(teamId, "hw-fresh", "hardware", []);
			// $slice on a missing operand is a hard aggregation error; the $ifNull guard must cover it
			await MonitorModel.updateOne({ _id: hardware._id }, { $unset: { recentChecks: 1 } });

			const monitors = await repo.findByIds([hardware._id.toString()], { recentChecks: "latestHardware" });

			expect(monitors).toHaveLength(1);
			expect(monitors[0].recentChecks).toEqual([]);
		});
	});

	describe("secret access", () => {
		const seedHardwareMonitor = (teamId: mongoose.Types.ObjectId, overrides: Record<string, unknown> = {}) =>
			MonitorModel.create({
				userId: new mongoose.Types.ObjectId(),
				teamId,
				name: "hardware",
				type: "hardware",
				url: "http://capture:59232/api/v1/metrics",
				...overrides,
			});

		it("never returns the secret on a normal load, and reports that one is set", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();
			const doc = await seedHardwareMonitor(teamId, { secret: "capture-secret", secretSet: true });

			const byId = await repo.findById(doc._id.toString(), teamId.toString());
			const lean = await repo.findByIdLean(doc._id.toString());
			const [listed] = await repo.findByTeamId(teamId.toString(), {});
			const [withStats] = await repo.findByTeamIdWithStats(teamId.toString(), {});

			for (const monitor of [byId, lean, listed, withStats]) {
				expect(monitor).not.toHaveProperty("secret");
				expect(monitor?.secretSet).toBe(true);
			}
		});

		it("reports no secret set for a monitor without one", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();
			const doc = await seedHardwareMonitor(teamId);

			const monitor = await repo.findByIdLean(doc._id.toString());

			expect(monitor?.secretSet).toBe(false);
		});

		it("does not return the secret from a create or an update", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();
			const doc = await seedHardwareMonitor(teamId, { secret: "capture-secret", secretSet: true });

			const updated = await repo.updateById(doc._id.toString(), teamId.toString(), { secret: "rotated", secretSet: true });

			expect(updated).not.toHaveProperty("secret");
			expect(updated.secretSet).toBe(true);
			await expect(repo.findSecretById(doc._id.toString())).resolves.toBe("rotated");
		});

		it("removes the secret with unsetSecret and stores the cleared flag", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();
			const doc = await seedHardwareMonitor(teamId, { secret: "capture-secret", secretSet: true });

			const updated = await repo.updateById(doc._id.toString(), teamId.toString(), { secretSet: false }, { unsetSecret: true });

			expect(updated.secretSet).toBe(false);
			await expect(repo.findSecretById(doc._id.toString())).resolves.toBeNull();
			const stored = await MonitorModel.collection.findOne({ _id: doc._id });
			expect(stored).not.toHaveProperty("secret");
		});

		it("does not write a secret passed beside unsetSecret", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();
			const doc = await seedHardwareMonitor(teamId, { secret: "capture-secret", secretSet: true });

			await repo.updateById(doc._id.toString(), teamId.toString(), { secret: "stale", secretSet: false }, { unsetSecret: true });

			await expect(repo.findSecretById(doc._id.toString())).resolves.toBeNull();
		});

		it("removes the secret and the proxy id in the same update", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();
			const doc = await seedHardwareMonitor(teamId, { secret: "capture-secret", secretSet: true, proxyId: new mongoose.Types.ObjectId() });

			await repo.updateById(doc._id.toString(), teamId.toString(), { secretSet: false }, { unsetSecret: true, unsetProxyId: true });

			const stored = await MonitorModel.collection.findOne({ _id: doc._id });
			expect(stored).not.toHaveProperty("secret");
			expect(stored).not.toHaveProperty("proxyId");
		});

		it("keeps the secret through an update that does not ask to unset it", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();
			const doc = await seedHardwareMonitor(teamId, { secret: "capture-secret", secretSet: true });

			const updated = await repo.updateById(doc._id.toString(), teamId.toString(), { name: "renamed" }, { unsetSecret: false });

			expect(updated.secretSet).toBe(true);
			await expect(repo.findSecretById(doc._id.toString())).resolves.toBe("capture-secret");
		});

		it("leaves the secret out of an ordinary model read", async () => {
			const doc = await seedHardwareMonitor(new mongoose.Types.ObjectId(), { secret: "capture-secret", secretSet: true });

			const loaded = await MonitorModel.findById(doc._id).lean();

			expect(loaded).not.toHaveProperty("secret");
			expect(loaded?.secretSet).toBe(true);
		});

		it("findSecretById returns the stored secret despite select: false", async () => {
			const repo = new MongoMonitorsRepository();
			const doc = await seedHardwareMonitor(new mongoose.Types.ObjectId(), { secret: "capture-secret", secretSet: true });

			await expect(repo.findSecretById(doc._id.toString())).resolves.toBe("capture-secret");
		});

		it("findSecretById returns null for a monitor without a secret and for an unknown id", async () => {
			const repo = new MongoMonitorsRepository();
			const doc = await seedHardwareMonitor(new mongoose.Types.ObjectId());

			await expect(repo.findSecretById(doc._id.toString())).resolves.toBeNull();
			await expect(repo.findSecretById(new mongoose.Types.ObjectId().toString())).resolves.toBeNull();
		});

		it("findSecretsByTeamId returns the team's secrets and no other team's", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();
			const first = await seedHardwareMonitor(teamId, { secret: "first", secretSet: true });
			const second = await seedHardwareMonitor(teamId, { secret: "second", secretSet: true });
			await seedHardwareMonitor(teamId);
			await seedHardwareMonitor(teamId, { secretSet: true }); // flag without secret: inconsistent, dropped
			await seedHardwareMonitor(new mongoose.Types.ObjectId(), { secret: "other-team", secretSet: true });

			const secrets = await repo.findSecretsByTeamId(teamId.toString());

			expect(secrets).toHaveLength(2);
			expect(secrets).toEqual(
				expect.arrayContaining([
					{ id: first._id.toString(), secret: "first" },
					{ id: second._id.toString(), secret: "second" },
				])
			);
		});
	});

	describe("request header access", () => {
		const headers = [
			{ key: "X-Api-Key", value: "abc" },
			{ key: "NC-Token", value: "tok" },
		];
		const seedHttpMonitor = (teamId: mongoose.Types.ObjectId, overrides: Record<string, unknown> = {}) =>
			MonitorModel.create({ userId: new mongoose.Types.ObjectId(), teamId, name: "http", type: "http", url: "https://example.com", ...overrides });

		it("returns header names but never values on a load, a create or an update", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();
			const created = await repo.create(
				{ name: "http", type: "http", url: "https://example.com", headers, headerKeys: ["X-Api-Key", "NC-Token"] } as never,
				teamId.toString(),
				new mongoose.Types.ObjectId().toString()
			);
			const loaded = await repo.findById(created.id, teamId.toString());
			const updated = await repo.updateById(created.id, teamId.toString(), { name: "renamed" });

			for (const monitor of [created, loaded, updated]) {
				expect(monitor).not.toHaveProperty("headers");
				expect(monitor.headerKeys).toEqual(["X-Api-Key", "NC-Token"]);
			}
			await expect(repo.findHeadersById(created.id)).resolves.toEqual(headers);
		});

		it("leaves the header values out of an ordinary model read", async () => {
			const doc = await seedHttpMonitor(new mongoose.Types.ObjectId(), { headers, headerKeys: ["X-Api-Key", "NC-Token"] });

			const loaded = await MonitorModel.findById(doc._id).lean();

			expect(loaded).not.toHaveProperty("headers");
			expect(loaded?.headerKeys).toEqual(["X-Api-Key", "NC-Token"]);
		});

		it("findHeadersById returns an empty list for a monitor without headers and for an unknown id", async () => {
			const repo = new MongoMonitorsRepository();
			const doc = await seedHttpMonitor(new mongoose.Types.ObjectId());

			await expect(repo.findHeadersById(doc._id.toString())).resolves.toEqual([]);
			await expect(repo.findHeadersById(new mongoose.Types.ObjectId().toString())).resolves.toEqual([]);
		});

		it("findHeadersByTeamId returns the team's headers and no other team's", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();
			const withHeaders = await seedHttpMonitor(teamId, { headers, headerKeys: ["X-Api-Key", "NC-Token"] });
			await seedHttpMonitor(teamId);
			await seedHttpMonitor(new mongoose.Types.ObjectId(), { headers, headerKeys: ["X-Api-Key", "NC-Token"] });

			await expect(repo.findHeadersByTeamId(teamId.toString())).resolves.toEqual([{ id: withHeaders._id.toString(), headers }]);
		});
	});

	describe("docker tls key access", () => {
		const seedDockerMonitor = (overrides: Record<string, unknown> = {}) =>
			MonitorModel.create({
				userId: new mongoose.Types.ObjectId(),
				teamId: new mongoose.Types.ObjectId(),
				name: "docker",
				type: "docker",
				url: "tcp://host",
				...overrides,
			});

		it("never returns the key on a normal load, even with the flag set", async () => {
			const repo = new MongoMonitorsRepository();
			const doc = await seedDockerMonitor({ dockerTlsKey: "v1.abc123.iv.tag.data", dockerTlsKeySet: true });

			const monitor = await repo.findByIdLean(doc._id.toString());

			expect(monitor?.dockerTlsKeySet).toBe(true);
			expect(monitor?.dockerTlsKey).toBeUndefined();
		});

		it("findDockerTlsKeyById returns the stored key despite select: false", async () => {
			const repo = new MongoMonitorsRepository();
			const doc = await seedDockerMonitor({ dockerTlsKey: "v1.abc123.iv.tag.data", dockerTlsKeySet: true });

			await expect(repo.findDockerTlsKeyById(doc._id.toString())).resolves.toBe("v1.abc123.iv.tag.data");
		});

		it("findDockerTlsKeyById returns null for a monitor without a key and for an unknown id", async () => {
			const repo = new MongoMonitorsRepository();
			const doc = await seedDockerMonitor({ url: "unix:///var/run/docker.sock" });

			await expect(repo.findDockerTlsKeyById(doc._id.toString())).resolves.toBeNull();
			await expect(repo.findDockerTlsKeyById(new mongoose.Types.ObjectId().toString())).resolves.toBeNull();
		});

		it("findAllDockerTlsKeys returns only rows with the flag set and a key present", async () => {
			const repo = new MongoMonitorsRepository();
			const keyed = await seedDockerMonitor({ dockerTlsKey: "v1.abc123.k1", dockerTlsKeySet: true });
			await seedDockerMonitor({ url: "unix:///var/run/docker.sock" });
			await seedDockerMonitor({ dockerTlsKeySet: true }); // flag without key: inconsistent, dropped
			await MonitorModel.create({
				userId: new mongoose.Types.ObjectId(),
				teamId: new mongoose.Types.ObjectId(),
				name: "http",
				type: "http",
				url: "https://example.com",
			});

			await expect(repo.findAllDockerTlsKeys()).resolves.toEqual([{ id: keyed._id.toString(), dockerTlsKey: "v1.abc123.k1" }]);
		});

		it("findDockerTlsKeysByTeamId returns the team's keys and no other team's", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();
			const keyed = await seedDockerMonitor({ teamId, dockerTlsKey: "v1.abc123.k1", dockerTlsKeySet: true });
			await seedDockerMonitor({ teamId, url: "unix:///var/run/docker.sock" });
			await seedDockerMonitor({ teamId, dockerTlsKeySet: true }); // flag without key: inconsistent, dropped
			await seedDockerMonitor({ dockerTlsKey: "v1.other.k", dockerTlsKeySet: true });

			await expect(repo.findDockerTlsKeysByTeamId(teamId.toString())).resolves.toEqual([{ id: keyed._id.toString(), dockerTlsKey: "v1.abc123.k1" }]);
		});

		it("updateDockerTlsKey replaces the key and nothing else", async () => {
			const repo = new MongoMonitorsRepository();
			const doc = await seedDockerMonitor({ dockerTlsKey: "v1.old.k", dockerTlsKeySet: true, dockerTlsCert: "cert" });

			await repo.updateDockerTlsKey(doc._id.toString(), "v1.new.k");

			const after = await MonitorModel.findById(doc._id).select("+dockerTlsKey").lean();
			expect(after?.dockerTlsKey).toBe("v1.new.k");
			expect(after?.dockerTlsCert).toBe("cert");
			expect(after?.dockerTlsKeySet).toBe(true);
			expect(after?.name).toBe("docker");
		});

		it("updateById removes the stored CA, certificate and key when asked to unset them", async () => {
			const repo = new MongoMonitorsRepository();
			const doc = await seedDockerMonitor({ dockerTlsCa: "ca", dockerTlsCert: "cert", dockerTlsKey: "v1.old.k", dockerTlsKeySet: true });

			const monitor = await repo.updateById(
				doc._id.toString(),
				doc.teamId.toString(),
				{ dockerTlsEnabled: false, dockerTlsCa: undefined, dockerTlsCert: undefined, dockerTlsKey: undefined, dockerTlsKeySet: false },
				{ unsetDockerTls: true }
			);

			expect(monitor.dockerTlsCa).toBeUndefined();
			expect(monitor.dockerTlsCert).toBeUndefined();
			const after = await MonitorModel.findById(doc._id).select("+dockerTlsKey").lean();
			expect(after).not.toHaveProperty("dockerTlsCa");
			expect(after).not.toHaveProperty("dockerTlsCert");
			expect(after).not.toHaveProperty("dockerTlsKey");
			expect(after?.dockerTlsKeySet).toBe(false);
			expect(after?.dockerTlsEnabled).toBe(false);
		});

		it("updateById keeps the stored CA, certificate and key otherwise", async () => {
			const repo = new MongoMonitorsRepository();
			const doc = await seedDockerMonitor({ dockerTlsCa: "ca", dockerTlsCert: "cert", dockerTlsKey: "v1.old.k", dockerTlsKeySet: true });

			await repo.updateById(doc._id.toString(), doc.teamId.toString(), { name: "renamed" });

			const after = await MonitorModel.findById(doc._id).select("+dockerTlsKey").lean();
			expect(after?.dockerTlsCa).toBe("ca");
			expect(after?.dockerTlsCert).toBe("cert");
			expect(after?.dockerTlsKey).toBe("v1.old.k");
		});
	});

	describe("heartbeat slugs", () => {
		const seedHeartbeatMonitor = (teamId: mongoose.Types.ObjectId, heartbeatSlug: string) =>
			MonitorModel.create({
				userId: new mongoose.Types.ObjectId(),
				teamId,
				name: heartbeatSlug,
				type: "heartbeat",
				heartbeatSlug,
			});

		const heartbeatBody = (heartbeatSlug: string) =>
			({ name: heartbeatSlug, type: "heartbeat", interval: 60_000, heartbeatSlug }) as unknown as Monitor;

		it("findHeartbeatBySlug finds the team's heartbeat monitor", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();
			const doc = await seedHeartbeatMonitor(teamId, "backup");

			await expect(repo.findHeartbeatBySlug(teamId.toString(), "backup")).resolves.toMatchObject({ id: doc._id.toString(), heartbeatSlug: "backup" });
		});

		it("findHeartbeatBySlug returns null for another team, an unknown slug and a non-heartbeat monitor", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();
			await seedHeartbeatMonitor(teamId, "backup");
			await MonitorModel.create({
				userId: new mongoose.Types.ObjectId(),
				teamId,
				name: "site",
				type: "http",
				url: "https://example.com",
				heartbeatSlug: "site",
			});

			await expect(repo.findHeartbeatBySlug(new mongoose.Types.ObjectId().toString(), "backup")).resolves.toBeNull();
			await expect(repo.findHeartbeatBySlug(teamId.toString(), "missing")).resolves.toBeNull();
			await expect(repo.findHeartbeatBySlug(teamId.toString(), "site")).resolves.toBeNull();
		});

		it("rejects a duplicate slug in one team on create", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();
			await seedHeartbeatMonitor(teamId, "backup");

			await expect(repo.create(heartbeatBody("backup"), teamId.toString(), new mongoose.Types.ObjectId().toString())).rejects.toMatchObject({
				definition: monitorErrors.heartbeatSlugTaken,
			});
		});

		it("allows the same slug in two teams", async () => {
			const repo = new MongoMonitorsRepository();
			await seedHeartbeatMonitor(new mongoose.Types.ObjectId(), "backup");

			await expect(
				repo.create(heartbeatBody("backup"), new mongoose.Types.ObjectId().toString(), new mongoose.Types.ObjectId().toString())
			).resolves.toMatchObject({
				heartbeatSlug: "backup",
			});
		});

		it("rejects changing a slug to one the team already uses", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();
			await seedHeartbeatMonitor(teamId, "backup");
			const other = await seedHeartbeatMonitor(teamId, "vacuum");

			await expect(repo.updateById(other._id.toString(), teamId.toString(), { heartbeatSlug: "backup" })).rejects.toMatchObject({
				definition: monitorErrors.heartbeatSlugTaken,
			});
		});

		it("findExistingHeartbeatSlugs returns only the slugs the team already uses", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();
			await seedHeartbeatMonitor(teamId, "a");
			await seedHeartbeatMonitor(teamId, "c");
			await seedHeartbeatMonitor(new mongoose.Types.ObjectId(), "b");

			const existing = await repo.findExistingHeartbeatSlugs(teamId.toString(), ["a", "b", "c"]);

			expect(existing.sort()).toEqual(["a", "c"]);
			await expect(repo.findExistingHeartbeatSlugs(teamId.toString(), [])).resolves.toEqual([]);
		});
	});

	describe("url validation", () => {
		// Edits post the whole form, so a heartbeat edit always carries url: ""
		it("updates a heartbeat monitor whose url is empty", async () => {
			const repo = new MongoMonitorsRepository();
			const doc = await MonitorModel.create({
				userId: new mongoose.Types.ObjectId(),
				teamId: new mongoose.Types.ObjectId(),
				name: "cron",
				type: "heartbeat",
			});

			const updated = await repo.updateById(doc._id.toString(), doc.teamId.toString(), { name: "renamed", url: "" });

			expect(updated.name).toBe("renamed");
			expect(updated.url).toBe("");
		});

		it("still requires a url when creating a non-heartbeat monitor", async () => {
			await expect(
				MonitorModel.create({
					userId: new mongoose.Types.ObjectId(),
					teamId: new mongoose.Types.ObjectId(),
					name: "site",
					type: "http",
				})
			).rejects.toThrow(/url/);
		});
	});

	describe("findStatusSummariesByTeamId", () => {
		const seedStatusMonitor = (teamId: mongoose.Types.ObjectId, overrides: Record<string, unknown>) =>
			MonitorModel.create({ userId: new mongoose.Types.ObjectId(), teamId, type: "http", url: "https://example.com", ...overrides });

		it("returns each monitor with its status and stats", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();
			const monitor = await seedStatusMonitor(teamId, { name: "API", status: "down" });
			await MonitorStatsModel.create({
				monitorId: monitor._id,
				uptimePercentage: 0.75,
				avgResponseTime: 120,
				lastResponseTime: 95,
				lastCheckTimestamp: 1790265600000,
			});

			const result = await repo.findStatusSummariesByTeamId(teamId.toString());

			expect(result).toEqual([
				{
					id: monitor._id.toString(),
					name: "API",
					type: "http",
					status: "down",
					uptimePercentage: 0.75,
					avgResponseTime: 120,
					lastResponseTime: 95,
					lastCheckTimestamp: 1790265600000,
				},
			]);
		});

		it("returns nothing but the status fields, even for a monitor with credentials", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();
			await seedStatusMonitor(teamId, {
				name: "Host",
				type: "hardware",
				url: "http://capture:59232/api/v1/metrics",
				secret: "capture-secret",
				secretSet: true,
			});

			const [status] = await repo.findStatusSummariesByTeamId(teamId.toString());

			expect(Object.keys(status).sort()).toEqual([
				"avgResponseTime",
				"id",
				"lastCheckTimestamp",
				"lastResponseTime",
				"name",
				"status",
				"type",
				"uptimePercentage",
			]);
		});

		it("leaves the stats undefined for a monitor that has none", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();
			await seedStatusMonitor(teamId, { name: "New" });

			const [status] = await repo.findStatusSummariesByTeamId(teamId.toString());

			expect(status).toMatchObject({ name: "New", status: "initializing" });
			expect(status.uptimePercentage).toBeUndefined();
			expect(status.avgResponseTime).toBeUndefined();
			expect(status.lastResponseTime).toBeUndefined();
			expect(status.lastCheckTimestamp).toBeUndefined();
		});

		it("returns every monitor of the team by name, and no other team's", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();
			await seedStatusMonitor(teamId, { name: "charlie", status: "paused" });
			await seedStatusMonitor(teamId, { name: "alpha", status: "up" });
			await seedStatusMonitor(teamId, { name: "bravo", type: "ping", status: "maintenance" });
			await seedStatusMonitor(new mongoose.Types.ObjectId(), { name: "other-team" });

			const result = await repo.findStatusSummariesByTeamId(teamId.toString());

			expect(result.map((monitor) => [monitor.name, monitor.type, monitor.status])).toEqual([
				["alpha", "http", "up"],
				["bravo", "ping", "maintenance"],
				["charlie", "http", "paused"],
			]);
		});

		it("is not capped at a page of 100", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();
			const monitors = Array.from({ length: 150 }, (_, index) => ({
				userId: new mongoose.Types.ObjectId(),
				teamId,
				name: `monitor-${String(index).padStart(3, "0")}`,
				type: "http",
				url: "https://example.com",
			}));
			await MonitorModel.insertMany(monitors);

			const result = await repo.findStatusSummariesByTeamId(teamId.toString());

			expect(result).toHaveLength(150);
		});

		it("returns an empty list for a team with no monitors", async () => {
			const repo = new MongoMonitorsRepository();

			await expect(repo.findStatusSummariesByTeamId(new mongoose.Types.ObjectId().toString())).resolves.toEqual([]);
		});
	});

	describe("findDashboardByTeamId", () => {
		const seedDashboardMonitor = async (teamId: mongoose.Types.ObjectId, name: string, type: string, status: string, uptimePercentage?: number) => {
			const monitor = await MonitorModel.create({ userId: new mongoose.Types.ObjectId(), teamId, name, type, status, url: "https://example.com" });
			if (uptimePercentage !== undefined) {
				await MonitorStatsModel.create({ monitorId: monitor._id, uptimePercentage, lastCheckTimestamp: 1790265600000 });
			}
			return monitor;
		};

		const seedTeam = async () => {
			const teamId = new mongoose.Types.ObjectId();
			await seedDashboardMonitor(teamId, "up-high", "http", "up", 0.99);
			await seedDashboardMonitor(teamId, "up-low", "http", "up", 0.5);
			await seedDashboardMonitor(teamId, "down-b", "ping", "down", 0.1);
			await seedDashboardMonitor(teamId, "down-a", "http", "down", 0);
			await seedDashboardMonitor(teamId, "paused", "hardware", "paused", 0.7);
			await seedDashboardMonitor(teamId, "no-stats", "http", "up");
			await seedDashboardMonitor(new mongoose.Types.ObjectId(), "other-team", "http", "down", 0);
			return teamId.toString();
		};

		it("returns summary and type counts scoped to the team", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = await seedTeam();

			const result = await repo.findDashboardByTeamId(teamId);

			expect(result.summary).toEqual({
				totalMonitors: 6,
				upMonitors: 3,
				downMonitors: 2,
				pausedMonitors: 1,
				initializingMonitors: 0,
				maintenanceMonitors: 0,
				breachedMonitors: 0,
			});
			expect(result.byType).toEqual([
				{ type: "http", count: 4 },
				{ type: "hardware", count: 1 },
				{ type: "ping", count: 1 },
			]);
		});

		it("returns down monitors as dashboard monitors, capped by limit", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = await seedTeam();

			const all = await repo.findDashboardByTeamId(teamId);
			const limited = await repo.findDashboardByTeamId(teamId, { limit: 1 });

			expect(all.down.map((monitor) => monitor.name)).toEqual(["down-a", "down-b"]);
			expect(all.down[0]).toEqual({
				id: expect.any(String),
				name: "down-a",
				url: "https://example.com",
				type: "http",
				status: "down",
				uptimePercentage: 0,
				lastCheckTimestamp: 1790265600000,
			});
			expect(limited.down.map((monitor) => monitor.name)).toEqual(["down-a"]);
		});

		it("ranks eligible monitors by uptime in the requested order, capped by limit", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = await seedTeam();

			const ascending = await repo.findDashboardByTeamId(teamId, { order: "asc" });
			const descending = await repo.findDashboardByTeamId(teamId, { order: "desc", limit: 2 });

			expect(ascending.uptime.map((monitor) => monitor.name)).toEqual(["down-a", "down-b", "up-low", "up-high"]);
			expect(descending.uptime.map((monitor) => monitor.name)).toEqual(["up-high", "up-low"]);
		});

		it("omits uptimePercentage for monitors with no stats instead of reporting 0%", async () => {
			const repo = new MongoMonitorsRepository();
			const teamId = new mongoose.Types.ObjectId();
			await seedDashboardMonitor(teamId, "down-no-stats", "http", "down");

			const result = await repo.findDashboardByTeamId(teamId.toString());

			expect(result.down).toHaveLength(1);
			expect(result.down[0].uptimePercentage).toBeUndefined();
			expect(result.uptime).toEqual([]);
		});

		it("returns a zeroed summary and empty lists for a team with no monitors", async () => {
			const repo = new MongoMonitorsRepository();

			const result = await repo.findDashboardByTeamId(new mongoose.Types.ObjectId().toString());

			expect(result.summary.totalMonitors).toBe(0);
			expect(result).toMatchObject({ byType: [], down: [], uptime: [] });
		});
	});
});
