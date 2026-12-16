import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { GroupModel } from "../../src/domain/groups/group.model.ts";
import MongoGroupsRepository from "../../src/domain/groups/group.repository.mongo.ts";
import { groupErrors } from "../../src/domain/groups/group.errors.ts";

let mongod: MongoMemoryServer;

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
	await GroupModel.init();
}, 120_000);

afterAll(async () => {
	await mongoose.disconnect();
	await mongod.stop();
});

beforeEach(async () => {
	await GroupModel.deleteMany({});
});

const newId = () => new mongoose.Types.ObjectId().toString();

const setup = () => ({ repo: new MongoGroupsRepository(), teamId: newId(), otherTeamId: newId() });

const notFound = { status: groupErrors.notFound.status, message: groupErrors.notFound.description };

describe("MongoGroupsRepository", () => {
	describe("create", () => {
		it("returns the group with its id, team, name and dates", async () => {
			const { repo, teamId } = setup();

			const group = await repo.create(teamId, "Websites");

			expect(group).toEqual({
				id: expect.stringMatching(/^[0-9a-f]{24}$/),
				teamId,
				name: "Websites",
				createdAt: expect.any(String),
				updatedAt: expect.any(String),
			});
		});

		it("refuses a second group of the same name in the team", async () => {
			const { repo, teamId } = setup();
			await repo.create(teamId, "Websites");

			await expect(repo.create(teamId, "Websites")).rejects.toMatchObject({
				status: groupErrors.nameTaken.status,
				message: 'A group named "Websites" already exists',
			});
		});

		it("allows a name that differs only by case", async () => {
			const { repo, teamId } = setup();
			await repo.create(teamId, "Websites");

			await expect(repo.create(teamId, "websites")).resolves.toMatchObject({ name: "websites" });
		});

		it("allows another team to use the same name", async () => {
			const { repo, teamId, otherTeamId } = setup();
			await repo.create(teamId, "Websites");

			await expect(repo.create(otherTeamId, "Websites")).resolves.toMatchObject({ teamId: otherTeamId });
		});
	});

	describe("findByTeamId", () => {
		it("returns the team's groups only, ordered by name ignoring case", async () => {
			const { repo, teamId, otherTeamId } = setup();
			await repo.create(teamId, "Websites");
			await repo.create(teamId, "apps");
			await repo.create(teamId, "VMs");
			await repo.create(otherTeamId, "Other");

			const groups = await repo.findByTeamId(teamId);

			expect(groups.map((group) => group.name)).toEqual(["apps", "VMs", "Websites"]);
		});

		it("returns an empty list for a team with no groups", async () => {
			const { repo, teamId } = setup();

			await expect(repo.findByTeamId(teamId)).resolves.toEqual([]);
		});
	});

	describe("findById", () => {
		it("returns the team's group", async () => {
			const { repo, teamId } = setup();
			const created = await repo.create(teamId, "Websites");

			await expect(repo.findById(created.id, teamId)).resolves.toEqual(created);
		});

		it("does not find another team's group", async () => {
			const { repo, teamId, otherTeamId } = setup();
			const created = await repo.create(teamId, "Websites");

			await expect(repo.findById(created.id, otherTeamId)).rejects.toMatchObject(notFound);
		});
	});

	describe("updateById", () => {
		it("renames the group", async () => {
			const { repo, teamId } = setup();
			const created = await repo.create(teamId, "Websites");

			const renamed = await repo.updateById(created.id, teamId, "Sites");

			expect(renamed).toMatchObject({ id: created.id, name: "Sites" });
			expect((await repo.findByTeamId(teamId)).map((group) => group.name)).toEqual(["Sites"]);
		});

		it("refuses a name another group of the team has", async () => {
			const { repo, teamId } = setup();
			await repo.create(teamId, "Websites");
			const other = await repo.create(teamId, "VMs");

			await expect(repo.updateById(other.id, teamId, "Websites")).rejects.toMatchObject({
				status: groupErrors.nameTaken.status,
				message: 'A group named "Websites" already exists',
			});
		});

		it("accepts the group's own name", async () => {
			const { repo, teamId } = setup();
			const created = await repo.create(teamId, "Websites");

			await expect(repo.updateById(created.id, teamId, "Websites")).resolves.toMatchObject({ name: "Websites" });
		});

		it("does not rename another team's group", async () => {
			const { repo, teamId, otherTeamId } = setup();
			const created = await repo.create(teamId, "Websites");

			await expect(repo.updateById(created.id, otherTeamId, "Sites")).rejects.toMatchObject(notFound);
			await expect(repo.findById(created.id, teamId)).resolves.toMatchObject({ name: "Websites" });
		});
	});

	describe("deleteById", () => {
		it("deletes the group and returns it", async () => {
			const { repo, teamId } = setup();
			const created = await repo.create(teamId, "Websites");

			await expect(repo.deleteById(created.id, teamId)).resolves.toEqual(created);
			await expect(repo.findByTeamId(teamId)).resolves.toEqual([]);
		});

		it("reports a group that is already gone", async () => {
			const { repo, teamId } = setup();
			const created = await repo.create(teamId, "Websites");
			await repo.deleteById(created.id, teamId);

			await expect(repo.deleteById(created.id, teamId)).rejects.toMatchObject(notFound);
		});

		it("does not delete another team's group", async () => {
			const { repo, teamId, otherTeamId } = setup();
			const created = await repo.create(teamId, "Websites");

			await expect(repo.deleteById(created.id, otherTeamId)).rejects.toMatchObject(notFound);
			await expect(repo.findById(created.id, teamId)).resolves.toEqual(created);
		});
	});
});
