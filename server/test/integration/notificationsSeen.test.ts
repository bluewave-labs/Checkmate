import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import express from "express";
import type { AddressInfo } from "node:net";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import AuthController from "../../src/api/controllers/authController.ts";
import { handleErrors } from "../../src/api/middleware/handleErrors.ts";
import { createVerifyJWT } from "../../src/api/middleware/verifyJWT.ts";
import { authRoutes } from "../../src/api/routes/authRoutes.ts";
import { buildRouter } from "../../src/api/routes/buildRouter.ts";
import { UserModel } from "../../src/domain/users/user.model.ts";
import MongoUsersRepository from "../../src/domain/users/user.repository.mongo.ts";
import { UserService } from "../../src/domain/users/user.service.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";
import { createSessionUsers } from "../helpers/createSessionUsers.ts";

const JWT_SECRET = "test-jwt-secret";
const sessionUsers = createSessionUsers(JWT_SECRET);
const PATH = "/user/notifications-seen";
const teamId = new mongoose.Types.ObjectId().toString();
const CREATED_SEEN_AT = "2026-12-01T12:00:00.000Z";

let mongod: MongoMemoryServer;
let base: string;
let close: () => Promise<void>;
let usersRepository: MongoUsersRepository;

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
	await UserModel.init();

	const logger = createMockLogger();
	usersRepository = new MongoUsersRepository();
	const service = new UserService({ logger, usersRepository } as never);
	const verifyJWT = createVerifyJWT({ getSettings: () => ({ jwtSecret: JWT_SECRET }) } as never, sessionUsers.repository);
	const lookup = { jwt: verifyJWT, statusPage: verifyJWT, apiKey: () => [verifyJWT] };

	const app = express();
	app.use(express.json());
	app.use("/auth", buildRouter(authRoutes, new AuthController(service), lookup));
	app.use(handleErrors(logger));
	const server = app.listen(0);
	await new Promise((resolve) => server.once("listening", resolve));
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/auth`;
	close = () => new Promise((resolve) => server.close(() => resolve()));
}, 120_000);

afterAll(async () => {
	await close();
	await mongoose.disconnect();
	await mongod.stop();
});

beforeEach(async () => {
	await UserModel.deleteMany({});
});

const createUser = async (email: string, role = "user") => {
	const user = await UserModel.create({
		firstName: "Ada",
		lastName: "Lovelace",
		email,
		password: "hashed",
		role: [role],
		teamId,
		notificationsSeenAt: new Date(CREATED_SEEN_AT),
	});
	return user._id.toString();
};

const session = (id: string, role = "user") => sessionUsers.sign({ id, teamId, role: [role] });

const markSeen = async (token: string | null, body?: unknown) => {
	const headers: Record<string, string> = { "Content-Type": "application/json" };
	if (token) headers.Authorization = `Bearer ${token}`;
	const response = await fetch(`${base}${PATH}`, { method: "POST", headers, body: body === undefined ? undefined : JSON.stringify(body) });
	return { status: response.status, body: await response.json() };
};

describe("POST /auth/user/notifications-seen", () => {
	it("stores the server's current time on the caller and returns the user", async () => {
		const id = await createUser("ada@example.com");
		const before = Date.now();

		const { status, body } = await markSeen(session(id));

		const after = Date.now();
		expect(status).toBe(200);
		expect(body.data.id).toBe(id);
		const returned = new Date(body.data.notificationsSeenAt).getTime();
		expect(returned).toBeGreaterThanOrEqual(before);
		expect(returned).toBeLessThanOrEqual(after);

		const stored = await UserModel.findById(id).lean();
		expect(stored?.notificationsSeenAt).toBeInstanceOf(Date);
		expect(stored?.notificationsSeenAt?.getTime()).toBe(returned);
	});

	it("does not return the password", async () => {
		const id = await createUser("ada@example.com");

		const { body } = await markSeen(session(id));

		expect(body.data.password).toBeUndefined();
	});

	it("ignores a time sent in the request", async () => {
		const id = await createUser("ada@example.com");
		const before = Date.now();

		const { status, body } = await markSeen(session(id), { notificationsSeenAt: "2999-01-01T00:00:00.000Z" });

		expect(status).toBe(200);
		const returned = new Date(body.data.notificationsSeenAt).getTime();
		expect(returned).toBeGreaterThanOrEqual(before);
		expect(returned).toBeLessThanOrEqual(Date.now());
	});

	it("moves the time forward when called again", async () => {
		const id = await createUser("ada@example.com");
		const first = await markSeen(session(id));
		await new Promise((resolve) => setTimeout(resolve, 5));

		const second = await markSeen(session(id));

		expect(new Date(second.body.data.notificationsSeenAt).getTime()).toBeGreaterThan(new Date(first.body.data.notificationsSeenAt).getTime());
	});

	it("leaves other users untouched", async () => {
		const id = await createUser("ada@example.com");
		const otherId = await createUser("grace@example.com");

		await markSeen(session(id));

		const other = await usersRepository.findById(otherId);
		expect(other.notificationsSeenAt).toBe(CREATED_SEEN_AT);
	});

	it("ignores a user id sent in the request", async () => {
		const id = await createUser("ada@example.com");
		const otherId = await createUser("grace@example.com");

		const { body } = await markSeen(session(id), { userId: otherId, id: otherId });

		expect(body.data.id).toBe(id);
		const other = await usersRepository.findById(otherId);
		expect(other.notificationsSeenAt).toBe(CREATED_SEEN_AT);
	});

	it("returns the stored time when the user is read afterwards", async () => {
		const id = await createUser("ada@example.com");

		const { body } = await markSeen(session(id));

		const user = await usersRepository.findById(id);
		expect(user.notificationsSeenAt).toBe(body.data.notificationsSeenAt);
	});

	it.each(["admin", "superadmin", "demo"])("is open to a user with the %s role", async (role) => {
		const id = await createUser("ada@example.com", role);

		const { status } = await markSeen(session(id, role));

		expect(status).toBe(200);
	});

	it("moves the demo user's time forward", async () => {
		const id = await createUser("demo@example.com", "demo");
		const before = Date.now();

		const { status } = await markSeen(session(id, "demo"));

		expect(status).toBe(200);
		const stored = await UserModel.findById(id).lean();
		expect(stored?.notificationsSeenAt?.getTime()).toBeGreaterThanOrEqual(before);
	});

	it("answers 401 without a token", async () => {
		const { status } = await markSeen(null);

		expect(status).toBe(401);
	});

	it("answers 404 when the user no longer exists", async () => {
		const id = new mongoose.Types.ObjectId().toString();

		const { status } = await markSeen(session(id));

		expect(status).toBe(404);
	});
});
