import { describe, expect, it, beforeAll, afterAll, beforeEach } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import MongoMaintenanceWindowsRepository from "../../src/domain/maintenance-windows/maintenance-window.repository.mongo.ts";
import { MaintenanceWindowModel } from "../../src/domain/maintenance-windows/maintenance-window.model.ts";

// ── Real-Mongo harness ─────────────────────────────────────────────────────────
// Monitor membership edits are persisted by MongoDB's array update semantics. This
// regression suite exercises the repository against a live engine so adding/removing
// monitors cannot silently become a service-only mock assertion.

let mongod: MongoMemoryServer;

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
	await MaintenanceWindowModel.init();
}, 120_000);

afterAll(async () => {
	await mongoose.disconnect();
	await mongod.stop();
});

beforeEach(async () => {
	await MaintenanceWindowModel.deleteMany({});
});

const makeId = () => new mongoose.Types.ObjectId();

describe("MongoMaintenanceWindowsRepository", () => {
	describe("updateById", () => {
		it("persists added and removed monitorIds when editing a maintenance window", async () => {
			const repo = new MongoMaintenanceWindowsRepository();
			const teamId = makeId();
			const removedMonitorId = makeId();
			const keptMonitorId = makeId();
			const addedMonitorId = makeId();
			const window = await MaintenanceWindowModel.create({
				teamId,
				monitorIds: [removedMonitorId, keptMonitorId],
				active: true,
				name: "Scheduled maintenance",
				duration: 60,
				durationUnit: "minutes",
				repeat: 0,
				start: new Date("2026-04-10T02:00:00Z"),
				end: new Date("2026-04-10T03:00:00Z"),
			});

			const updated = await repo.updateById(window._id.toString(), teamId.toString(), {
				monitorIds: [keptMonitorId.toString(), addedMonitorId.toString()],
			});

			expect(updated.monitorIds).toEqual([keptMonitorId.toString(), addedMonitorId.toString()]);
			expect(await repo.findByMonitorId(removedMonitorId.toString(), teamId.toString())).toEqual([]);
			expect((await repo.findByMonitorId(keptMonitorId.toString(), teamId.toString())).map((item) => item.id)).toEqual([window._id.toString()]);
			expect((await repo.findByMonitorId(addedMonitorId.toString(), teamId.toString())).map((item) => item.id)).toEqual([window._id.toString()]);
		});
	});
	describe("removeMonitorFromMaintenanceWindows", () => {
		const seedWindow = (teamId: mongoose.Types.ObjectId, monitorIds: mongoose.Types.ObjectId[]) =>
			MaintenanceWindowModel.create({
				teamId,
				monitorIds,
				active: true,
				name: "Scheduled maintenance",
				duration: 60,
				durationUnit: "minutes",
				repeat: 0,
				start: new Date("2026-04-10T02:00:00Z"),
				end: new Date("2026-04-10T03:00:00Z"),
			});

		it("removes the monitor from every window of the team and keeps the other monitors", async () => {
			const repo = new MongoMaintenanceWindowsRepository();
			const teamId = makeId();
			const deletedMonitorId = makeId();
			const keptMonitorId = makeId();
			const first = await seedWindow(teamId, [deletedMonitorId, keptMonitorId]);
			const second = await seedWindow(teamId, [deletedMonitorId]);

			const modified = await repo.removeMonitorFromMaintenanceWindows(deletedMonitorId.toString(), teamId.toString());

			expect(modified).toBe(2);
			expect((await repo.findById(first._id.toString(), teamId.toString())).monitorIds).toEqual([keptMonitorId.toString()]);
			expect((await repo.findById(second._id.toString(), teamId.toString())).monitorIds).toEqual([]);
		});

		it("does not touch another team's windows", async () => {
			const repo = new MongoMaintenanceWindowsRepository();
			const teamId = makeId();
			const otherTeamId = makeId();
			const monitorId = makeId();
			const otherWindow = await seedWindow(otherTeamId, [monitorId]);

			const modified = await repo.removeMonitorFromMaintenanceWindows(monitorId.toString(), teamId.toString());

			expect(modified).toBe(0);
			expect((await repo.findById(otherWindow._id.toString(), otherTeamId.toString())).monitorIds).toEqual([monitorId.toString()]);
		});
	});

	describe("updateById expiry", () => {
		const repo = new MongoMaintenanceWindowsRepository();
		const teamId = makeId().toString();
		const oldEnd = "2099-01-01T03:00:00.000Z";
		const newEnd = "2099-01-01T05:00:00.000Z";
		const daily = 86_400_000;

		const createWindow = (repeat: number) =>
			repo.create({
				teamId,
				monitorIds: [makeId().toString()],
				name: "Scheduled maintenance",
				duration: 60,
				durationUnit: "minutes",
				repeat,
				start: "2099-01-01T02:00:00.000Z",
				end: oldEnd,
			});

		const readExpiry = async (id: string) => (await MaintenanceWindowModel.findById(id))?.expiry?.toISOString();

		it("moves expiry when a one-time window's end changes", async () => {
			const { id } = await createWindow(0);
			await repo.updateById(id, teamId, { end: newEnd });
			expect(await readExpiry(id)).toBe(newEnd);
		});

		it("clears expiry when a window becomes repeating", async () => {
			const { id } = await createWindow(0);
			await repo.updateById(id, teamId, { repeat: daily });
			expect(await readExpiry(id)).toBeUndefined();
		});

		it("sets expiry when a window becomes one-time", async () => {
			const { id } = await createWindow(daily);
			await repo.updateById(id, teamId, { repeat: 0 });
			expect(await readExpiry(id)).toBe(oldEnd);
		});

		it("keeps expiry on an unrelated edit", async () => {
			const { id } = await createWindow(0);
			await repo.updateById(id, teamId, { name: "Renamed" });
			expect(await readExpiry(id)).toBe(oldEnd);
		});
	});

	describe("description persistence", () => {
		const repo = new MongoMaintenanceWindowsRepository();

		it("persists and returns description on create and update", async () => {
			const teamId = makeId().toString();
			const created = await repo.create({
				teamId,
				monitorIds: [makeId().toString()],
				name: "Database Upgrade",
				description: "Upgrading primary cluster",
				duration: 60,
				durationUnit: "minutes",
				repeat: 0,
				start: "2099-01-01T02:00:00.000Z",
				end: "2099-01-01T03:00:00.000Z",
			});

			expect(created.description).toBe("Upgrading primary cluster");

			const fetched = await repo.findById(created.id, teamId);
			expect(fetched.description).toBe("Upgrading primary cluster");

			const updated = await repo.updateById(created.id, teamId, {
				description: "Upgrading primary and replica clusters",
			});
			expect(updated.description).toBe("Upgrading primary and replica clusters");
		});

		it("omits description for existing windows without one", async () => {
			const teamId = makeId().toString();
			const legacy = await MaintenanceWindowModel.create({
				teamId: new mongoose.Types.ObjectId(teamId),
				monitorIds: [makeId()],
				active: true,
				name: "Legacy Window",
				duration: 30,
				durationUnit: "minutes",
				repeat: 0,
				start: new Date("2099-01-01T02:00:00Z"),
				end: new Date("2099-01-01T02:30:00Z"),
			});

			const fetched = await repo.findById(legacy._id.toString(), teamId);
			expect(fetched.description).toBeUndefined();
			expect("description" in fetched).toBe(false);
		});
	});
});
