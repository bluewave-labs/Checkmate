import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { StatusPageModel } from "../../src/domain/status-pages/status-page.model.ts";
import MongoStatusPagesRepository from "../../src/domain/status-pages/status-page-repository.mongo.ts";

let mongod: MongoMemoryServer;

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
	await StatusPageModel.init();
}, 120_000);

afterAll(async () => {
	await mongoose.disconnect();
	await mongod.stop();
});

beforeEach(async () => {
	await StatusPageModel.deleteMany({});
});

type MonitorLists = {
	monitors?: mongoose.Types.ObjectId[];
	subMonitors?: mongoose.Types.ObjectId[];
};

const seedPage = (url: string, lists: MonitorLists) =>
	StatusPageModel.create({
		userId: new mongoose.Types.ObjectId(),
		teamId: new mongoose.Types.ObjectId(),
		companyName: url,
		url,
		...lists,
	});

const loadLists = async (url: string) => {
	const page = await StatusPageModel.findOne({ url }).lean();
	return {
		monitors: (page?.monitors ?? []).map(String),
		subMonitors: (page?.subMonitors ?? []).map(String),
	};
};

describe("MongoStatusPagesRepository", () => {
	describe("removeMonitorFromStatusPages", () => {
		it("removes the monitor from both lists of a page and keeps the other ids", async () => {
			const repo = new MongoStatusPagesRepository();
			const deleted = new mongoose.Types.ObjectId();
			const kept = new mongoose.Types.ObjectId();
			await seedPage("both-lists", { monitors: [deleted, kept], subMonitors: [kept, deleted] });

			const modified = await repo.removeMonitorFromStatusPages(deleted.toString());

			expect(modified).toBe(1);
			expect(await loadLists("both-lists")).toEqual({ monitors: [kept.toString()], subMonitors: [kept.toString()] });
		});

		it("finds a page that holds the monitor only in subMonitors", async () => {
			const repo = new MongoStatusPagesRepository();
			const deleted = new mongoose.Types.ObjectId();
			const kept = new mongoose.Types.ObjectId();
			await seedPage("one-list", { monitors: [kept], subMonitors: [deleted] });

			const modified = await repo.removeMonitorFromStatusPages(deleted.toString());

			expect(modified).toBe(1);
			expect(await loadLists("one-list")).toEqual({ monitors: [kept.toString()], subMonitors: [] });
		});

		it("removes the monitor from every page that holds it and leaves other pages alone", async () => {
			const repo = new MongoStatusPagesRepository();
			const deleted = new mongoose.Types.ObjectId();
			const kept = new mongoose.Types.ObjectId();
			await seedPage("first", { monitors: [deleted] });
			await seedPage("second", { monitors: [kept], subMonitors: [deleted] });
			await seedPage("untouched", { monitors: [kept], subMonitors: [kept] });

			const modified = await repo.removeMonitorFromStatusPages(deleted.toString());

			expect(modified).toBe(2);
			expect((await loadLists("first")).monitors).toEqual([]);
			expect((await loadLists("second")).subMonitors).toEqual([]);
			expect(await loadLists("untouched")).toEqual({ monitors: [kept.toString()], subMonitors: [kept.toString()] });
		});

		it("returns 0 when no page holds the monitor", async () => {
			const repo = new MongoStatusPagesRepository();
			await seedPage("empty", { monitors: [new mongoose.Types.ObjectId()] });

			await expect(repo.removeMonitorFromStatusPages(new mongoose.Types.ObjectId().toString())).resolves.toBe(0);
		});
	});
});
