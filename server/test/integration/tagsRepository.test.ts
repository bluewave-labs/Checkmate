import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { TagModel } from "../../src/domain/tags/tag.model.ts";
import MongoTagsRepository from "../../src/domain/tags/tag.repository.mongo.ts";
import { tagErrors } from "../../src/domain/tags/tag.errors.ts";

let mongod: MongoMemoryServer;

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
	await TagModel.init();
}, 120_000);

afterAll(async () => {
	await mongoose.disconnect();
	await mongod.stop();
});

beforeEach(async () => {
	await TagModel.deleteMany({});
});

const newId = () => new mongoose.Types.ObjectId().toString();

const setup = () => ({ repo: new MongoTagsRepository(), teamId: newId() });

describe("MongoTagsRepository", () => {
	describe("updateById", () => {
		it("renames the tag", async () => {
			const { repo, teamId } = setup();
			const created = await repo.create({ teamId, name: "prod" });

			const renamed = await repo.updateById(created.id, teamId, { name: "production" });

			expect(renamed).toMatchObject({ id: created.id, name: "production" });
		});

		it("refuses a name another tag of the team has", async () => {
			const { repo, teamId } = setup();
			await repo.create({ teamId, name: "prod" });
			const other = await repo.create({ teamId, name: "staging" });

			await expect(repo.updateById(other.id, teamId, { name: "prod" })).rejects.toMatchObject({
				status: tagErrors.nameTaken.status,
				message: 'A tag named "prod" already exists',
			});
		});

		it("accepts the tag's own name", async () => {
			const { repo, teamId } = setup();
			const created = await repo.create({ teamId, name: "prod" });

			await expect(repo.updateById(created.id, teamId, { name: "prod", color: "#13715B" })).resolves.toMatchObject({ name: "prod" });
		});
	});
});
