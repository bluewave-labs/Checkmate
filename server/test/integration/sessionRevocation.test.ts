import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import express, { type RequestHandler } from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import type { AddressInfo } from "node:net";
import { MongoMemoryServer } from "mongodb-memory-server";
import { handleErrors } from "../../src/api/middleware/handleErrors.ts";
import { isAllowed } from "../../src/api/middleware/isAllowed.ts";
import { generalApiLimiter } from "../../src/api/middleware/rateLimiter.ts";
import { createVerifyJWT } from "../../src/api/middleware/verifyJWT.ts";
import { UserModel } from "../../src/domain/users/user.model.ts";
import MongoUsersRepository from "../../src/domain/users/user.repository.mongo.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";

const JWT_SECRET = "test-jwt-secret";
const teamId = new mongoose.Types.ObjectId().toString();
const userId = new mongoose.Types.ObjectId().toString();
const nowSeconds = Math.floor(Date.now() / 1000);

let mongod: MongoMemoryServer;
let base: string;
let close: () => Promise<void>;

const echo: RequestHandler = (req, res) => {
	res.json({ user: req.user });
};

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());

	const verifyJWT = createVerifyJWT({ getSettings: () => ({ jwtSecret: JWT_SECRET }) } as never, new MongoUsersRepository());
	const app = express();
	app.use(generalApiLimiter(false));
	app.get("/me", verifyJWT, echo);
	app.get("/admin", verifyJWT, isAllowed(["admin", "superadmin"]), echo);
	app.use(handleErrors(createMockLogger()));
	const server = app.listen(0);
	await new Promise((resolve) => server.once("listening", resolve));
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	close = () => new Promise((resolve) => server.close(() => resolve()));
}, 120_000);

afterAll(async () => {
	await close();
	await mongoose.disconnect();
	await mongod.stop();
});

beforeEach(async () => {
	await UserModel.deleteMany({});
	await UserModel.create({
		_id: userId,
		teamId,
		firstName: "Ada",
		lastName: "Lovelace",
		email: "ada@example.com",
		password: "hash",
		role: ["admin"],
	});
});

const token = (overrides: Record<string, unknown> = {}) =>
	jwt.sign({ id: userId, teamId, role: ["admin"], email: "ada@example.com", iat: nowSeconds - 60, ...overrides }, JWT_SECRET);

const get = async (path: string, session = token()) => {
	const res = await fetch(`${base}${path}`, { headers: { authorization: `Bearer ${session}` } });
	return { status: res.status, body: (await res.json()) as { user?: Record<string, unknown> } };
};

describe("session revocation", () => {
	it("accepts a session of an existing user and exposes only identity fields", async () => {
		const { status, body } = await get("/me");

		expect(status).toBe(200);
		expect(body.user).toEqual({ id: userId, teamId, role: ["admin"], email: "ada@example.com", firstName: "Ada", lastName: "Lovelace" });
	});

	it("rejects the session of a deleted user", async () => {
		await UserModel.deleteOne({ _id: userId });

		expect((await get("/me")).status).toBe(401);
	});

	it("applies a demotion to a session issued before it", async () => {
		await UserModel.updateOne({ _id: userId }, { role: ["user"] });

		expect((await get("/admin")).status).toBe(403);
		expect((await get("/me")).body.user?.role).toEqual(["user"]);
	});

	it("takes the team from the user and not from the token", async () => {
		const { body } = await get("/me", token({ teamId: new mongoose.Types.ObjectId().toString() }));

		expect(body.user?.teamId).toBe(teamId);
	});

	it.each([
		["before", -1, 401],
		["in the same second as", 0, 200],
		["after", 1, 200],
	])("answers a session issued %s the password change", async (_label, offset, expected) => {
		await UserModel.updateOne({ _id: userId }, { passwordChangedAt: new Date(nowSeconds * 1000 + 500) });

		expect((await get("/me", token({ iat: nowSeconds + offset }))).status).toBe(expected);
	});

	it.each([
		["a token signed with another secret", () => jwt.sign({ id: userId, teamId, role: ["admin"] }, "other-secret")],
		["an expired token", () => token({ exp: nowSeconds - 1 })],
		["a payload without a user id", () => jwt.sign({ teamId, role: ["admin"] }, JWT_SECRET)],
	])("rejects %s", async (_label, makeToken) => {
		expect((await get("/me", makeToken())).status).toBe(401);
	});
});
