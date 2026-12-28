import { describe, expect, it, jest } from "@jest/globals";
import crypto from "crypto";
import { UserService } from "../../../src/domain/users/user.service.ts";
import { userErrors } from "../../../src/domain/users/user.errors.ts";
import { emailErrors } from "../../../src/service/email.errors.ts";
import { AppError } from "../../../src/utils/AppError.ts";
import { createMockLogger } from "../../helpers/createMockLogger.ts";
import { toUserResponse, type User, type UserRole } from "../../../src/domain/users/user.type.ts";

// ── Helpers ──────────────────────────────────────────────────────────────────

const makeUser = (overrides?: Partial<User>): User => ({
	id: "user-1",
	firstName: "Test",
	lastName: "User",
	email: "test@example.com",
	password: "$2a$10$hashedpassword",
	isActive: true,
	isVerified: true,
	role: ["user"] as UserRole[],
	teamId: "team-1",
	createdAt: "2026-01-01T00:00:00Z",
	updatedAt: "2026-01-01T00:00:00Z",
	...overrides,
});

const makeUserResponse = (overrides: Partial<User> = {}) => toUserResponse(makeUser(overrides));

const makeAppSettings = () => ({
	jwtSecret: "test-secret",
	jwtTTL: "99d" as const,
	nodeEnv: "development",
	logLevel: "debug",
	clientHost: "http://localhost:5173",
	dbConnectionString: "mongodb://localhost:27017/test_db",
	dbType: "mongodb" as const,
});

const createService = (overrides?: Record<string, unknown>) => {
	const logger = createMockLogger();
	const usersRepository = {
		create: jest.fn().mockResolvedValue(makeUserResponse()),
		findByEmail: jest.fn().mockResolvedValue(makeUser()),
		findByEmailOrNull: jest.fn().mockResolvedValue(makeUser()),
		findById: jest.fn().mockResolvedValue(makeUserResponse()),
		findAll: jest.fn().mockResolvedValue([makeUserResponse()]),
		updateById: jest.fn().mockResolvedValue(makeUserResponse()),
		deleteById: jest.fn().mockResolvedValue(makeUser()),
		findSuperAdmin: jest.fn().mockResolvedValue(true),
	};
	const invitesRepository = {
		findByTokenAndDelete: jest.fn().mockResolvedValue({ role: ["user"], teamId: "team-1", email: "invited@example.com" }),
	};
	const recoveryTokensRepository = {
		create: jest.fn().mockResolvedValue({ token: "recovery-token-123", email: "test@example.com" }),
		findByToken: jest.fn().mockResolvedValue({ token: "recovery-token-123", email: "test@example.com" }),
		deleteManyByEmail: jest.fn().mockResolvedValue(1),
	};
	const settingsRepository = {
		update: jest.fn().mockResolvedValue({}),
	};
	const teamsRepository = {
		create: jest.fn().mockResolvedValue({ id: "team-new" }),
	};
	const monitorsRepository = {
		findByTeamId: jest.fn().mockResolvedValue([{ id: "mon-1" }, { id: "mon-2" }]),
	};
	const emailService = {
		buildEmail: jest.fn().mockResolvedValue("<html>Welcome</html>"),
		sendEmail: jest.fn().mockResolvedValue("msg-id-123"),
		assertConfigured: jest.fn().mockResolvedValue(undefined),
	};
	const settingsService = {
		getSettings: jest.fn().mockReturnValue(makeAppSettings()),
	};
	const scheduler = {
		deleteJob: jest.fn().mockResolvedValue(undefined),
	};
	const jwtMock = {
		sign: jest.fn().mockReturnValue("jwt-token-123"),
	};
	const cryptoMock = {
		randomBytes: jest.fn().mockReturnValue({ toString: () => "random-hex-secret" }),
	};

	const defaults = {
		logger,
		usersRepository,
		invitesRepository,
		recoveryTokensRepository,
		settingsRepository,
		teamsRepository,
		monitorsRepository,
		emailService,
		settingsService,
		scheduler,
		jwt: jwtMock,
		crypto: cryptoMock,
		...overrides,
	};

	const service = new UserService(defaults as any);
	return { service, ...defaults };
};

// ── Tests ────────────────────────────────────────────────────────────────────

describe("UserService", () => {
	// ── issueToken ──────────────────────────────────────────────────────────

	describe("issueToken", () => {
		it("signs a JWT with the payload and settings", () => {
			const { service, jwt: jwtMock } = createService();
			const user = makeUser();
			const settings = makeAppSettings();

			const token = service.issueToken(user, settings);

			expect(token).toBe("jwt-token-123");
			expect(jwtMock.sign).toHaveBeenCalledWith(user, "test-secret", { expiresIn: "99d" });
		});
	});

	// ── registerUser ────────────────────────────────────────────────────────

	describe("registerUser", () => {
		it("lowercases the email of an invite stored with uppercase letters", async () => {
			const { service, usersRepository, invitesRepository } = createService();
			invitesRepository.findByTokenAndDelete.mockResolvedValue({ role: ["user"], teamId: "team-1", email: "Invited@Example.com" });

			await service.registerUser({ password: "password123" }, "invite-token", "", null);

			expect(usersRepository.create).toHaveBeenCalledWith(expect.objectContaining({ email: "invited@example.com" }), null);
		});

		it("registers an invited user when superadmin exists", async () => {
			const { service, usersRepository, invitesRepository } = createService();

			const result = await service.registerUser({ password: "password123" }, "invite-token", "", null);

			expect(invitesRepository.findByTokenAndDelete).toHaveBeenCalledWith("invite-token");
			expect(usersRepository.create).toHaveBeenCalledWith(
				expect.objectContaining({ role: ["user"], teamId: "team-1", email: "invited@example.com" }),
				null
			);
			expect(result.token).toBe("jwt-token-123");
			expect(result.user).toBeDefined();
		});

		it("creates first user as superadmin with new team and JWT secret", async () => {
			const {
				service,
				usersRepository,
				teamsRepository,
				settingsRepository,
				crypto: cryptoMock,
			} = createService({
				usersRepository: {
					create: jest.fn().mockResolvedValue(makeUserResponse({ role: ["superadmin"], teamId: "team-new" })),
					findByEmail: jest.fn(),
					findById: jest.fn(),
					findAll: jest.fn(),
					updateById: jest.fn(),
					deleteById: jest.fn(),
					findSuperAdmin: jest.fn().mockResolvedValue(false),
				},
			});

			const result = await service.registerUser({ email: "first@example.com", password: "password123" }, "", "", null);

			expect(cryptoMock.randomBytes).toHaveBeenCalledWith(64);
			expect(settingsRepository.update).toHaveBeenCalledWith({ jwtSecret: "random-hex-secret" });
			expect(teamsRepository.create).toHaveBeenCalledWith("first@example.com");
			expect(result.user).toBeDefined();
		});

		it("throws when first user has no email", async () => {
			const { service } = createService({
				usersRepository: {
					create: jest.fn(),
					findByEmail: jest.fn(),
					findById: jest.fn(),
					findAll: jest.fn(),
					updateById: jest.fn(),
					deleteById: jest.fn(),
					findSuperAdmin: jest.fn().mockResolvedValue(false),
				},
			});

			await expect(service.registerUser({ password: "pass" }, "", "", null)).rejects.toMatchObject({ definition: userErrors.firstUserEmailRequired });
		});

		describe("setup token", () => {
			const createFirstAccountService = (setupToken: string | null) =>
				createService({
					usersRepository: {
						create: jest.fn().mockResolvedValue(makeUserResponse({ role: ["superadmin"], teamId: "team-new" })),
						findByEmail: jest.fn(),
						findById: jest.fn(),
						findAll: jest.fn(),
						updateById: jest.fn(),
						deleteById: jest.fn(),
						findSuperAdmin: jest.fn().mockResolvedValue(false),
					},
					settingsService: {
						getSettings: jest.fn().mockReturnValue({ ...makeAppSettings(), setupToken }),
					},
					crypto: {
						randomBytes: jest.fn().mockReturnValue({ toString: () => "random-hex-secret" }),
						createHash: crypto.createHash,
						timingSafeEqual: crypto.timingSafeEqual,
					},
				});

			it("creates the first account when the submitted token matches", async () => {
				const { service, usersRepository } = createFirstAccountService("correct-setup-token");

				const result = await service.registerUser({ email: "first@example.com", password: "password123" }, "", "correct-setup-token", null);

				expect(result.user).toBeDefined();
				expect(usersRepository.create).toHaveBeenCalledWith(expect.objectContaining({ role: ["superadmin"] }), null);
			});

			it("rejects a wrong token and writes nothing", async () => {
				const { service, usersRepository, settingsRepository, teamsRepository } = createFirstAccountService("correct-setup-token");

				await expect(
					service.registerUser({ email: "first@example.com", password: "password123" }, "", "wrong-setup-token", null)
				).rejects.toMatchObject({ definition: userErrors.setupTokenInvalid });

				expect(settingsRepository.update).not.toHaveBeenCalled();
				expect(teamsRepository.create).not.toHaveBeenCalled();
				expect(usersRepository.create).not.toHaveBeenCalled();
			});

			it("rejects a missing token when one is configured", async () => {
				const { service, usersRepository } = createFirstAccountService("correct-setup-token");

				await expect(service.registerUser({ email: "first@example.com", password: "password123" }, "", "", null)).rejects.toMatchObject({
					definition: userErrors.setupTokenInvalid,
				});

				expect(usersRepository.create).not.toHaveBeenCalled();
			});

			it("rejects a token that only shares a prefix with the configured one", async () => {
				const { service } = createFirstAccountService("correct-setup-token");

				await expect(service.registerUser({ email: "first@example.com", password: "password123" }, "", "correct-setup", null)).rejects.toMatchObject({
					definition: userErrors.setupTokenInvalid,
				});
			});

			it("creates the first account without a token when none is configured", async () => {
				const { service, usersRepository } = createFirstAccountService(null);

				const result = await service.registerUser({ email: "first@example.com", password: "password123" }, "", "", null);

				expect(result.user).toBeDefined();
				expect(usersRepository.create).toHaveBeenCalled();
			});

			it("ignores a submitted token when none is configured", async () => {
				const { service, usersRepository } = createFirstAccountService(null);

				await service.registerUser({ email: "first@example.com", password: "password123" }, "", "anything", null);

				expect(usersRepository.create).toHaveBeenCalled();
			});

			it("does not consult the setup token for an invite registration", async () => {
				const { service, usersRepository, invitesRepository } = createService({
					settingsService: {
						getSettings: jest.fn().mockReturnValue({ ...makeAppSettings(), setupToken: "correct-setup-token" }),
					},
				});

				await service.registerUser({ password: "password123" }, "invite-token", "", null);

				expect(invitesRepository.findByTokenAndDelete).toHaveBeenCalledWith("invite-token");
				expect(usersRepository.create).toHaveBeenCalled();
			});
		});

		it("sends welcome email after registration", async () => {
			const { service, emailService } = createService();

			await service.registerUser({ password: "pass" }, "invite-token", "", null);

			expect(emailService.buildEmail).toHaveBeenCalledWith("welcomeEmailTemplate", expect.objectContaining({ name: "Test" }));
			expect(emailService.sendEmail).toHaveBeenCalledWith("test@example.com", "Welcome to Uptime Monitor", "<html>Welcome</html>");
		});

		it("logs warning when welcome email build returns null", async () => {
			const { service, logger } = createService({
				emailService: {
					buildEmail: jest.fn().mockResolvedValue(null),
					sendEmail: jest.fn(),
				},
			});

			const result = await service.registerUser({ password: "pass" }, "invite-token", "", null);

			expect(result.user).toBeDefined();
			expect(logger.warn).toHaveBeenCalledWith({ err: new Error("Failed to build welcome email HTML") }, "Failed to send welcome email");
		});

		// The welcome email is fire-and-forget, but its .catch() only runs if sendEmail
		// actually rejects; swallowing the transport error made that handler dead code.
		it("logs a warning when the welcome email fails to send", async () => {
			const { service, logger } = createService({
				emailService: {
					buildEmail: jest.fn().mockResolvedValue("<html>Welcome</html>"),
					sendEmail: jest.fn().mockRejectedValue(new Error("SMTP auth failed")),
				},
			});

			const result = await service.registerUser({ password: "pass" }, "invite-token", "", null);

			expect(result.user).toBeDefined();
			expect(logger.warn).toHaveBeenCalledWith({ err: new Error("SMTP auth failed") }, "Failed to send welcome email");
		});

		it("uses default role when invite has no role", async () => {
			const { service, usersRepository } = createService({
				invitesRepository: {
					findByTokenAndDelete: jest.fn().mockResolvedValue({ role: undefined, teamId: "team-1", email: "invited@example.com" }),
				},
			});

			await service.registerUser({ password: "pass" }, "invite-token", "", null);

			expect(usersRepository.create).toHaveBeenCalledWith(expect.objectContaining({ role: ["user"] }), null);
		});

		it("registers user without password", async () => {
			const { service, usersRepository } = createService();

			await service.registerUser({}, "invite-token", "", null);

			const call = (usersRepository.create as jest.Mock).mock.calls[0] as any[];
			// Password should not be hashed since it was never provided
			expect(call[0].password).toBeUndefined();
		});

		it("logs warning when sendEmail rejects (fire-and-forget)", async () => {
			const { service, logger } = createService({
				emailService: {
					buildEmail: jest.fn().mockResolvedValue("<html>ok</html>"),
					sendEmail: jest.fn().mockRejectedValue(new Error("SMTP down")),
				},
			});

			await service.registerUser({ password: "pass" }, "invite-token", "", null);
			await new Promise((r) => setTimeout(r, 10));

			expect(logger.warn).toHaveBeenCalledWith({ err: new Error("SMTP down") }, "Failed to send welcome email");
		});

		it("logs a non-Error rejection from sendEmail under err", async () => {
			const { service, logger } = createService({
				emailService: {
					buildEmail: jest.fn().mockResolvedValue("<html>ok</html>"),
					sendEmail: jest.fn().mockRejectedValue("string error"),
				},
			});

			await service.registerUser({ password: "pass" }, "invite-token", "", null);
			await new Promise((r) => setTimeout(r, 10));

			expect(logger.warn).toHaveBeenCalledWith({ err: "string error" }, "Failed to send welcome email");
		});

		it("logs a non-Error thrown by buildEmail under err", async () => {
			const { service, logger } = createService({
				emailService: {
					buildEmail: jest.fn().mockRejectedValue(42),
					sendEmail: jest.fn(),
				},
			});

			const result = await service.registerUser({ password: "pass" }, "invite-token", "", null);

			expect(result.user).toBeDefined();
			expect(logger.warn).toHaveBeenCalledWith({ err: 42 }, "Failed to send welcome email");
		});
	});

	// ── createUser ──────────────────────────────────────────────────────────

	describe("createUser", () => {
		it("creates a user with hashed password and assigned team", async () => {
			const { service, usersRepository } = createService();

			const result = await service.createUser({ password: "pass", role: ["user"] }, "team-1", ["superadmin"], null);

			expect(usersRepository.create).toHaveBeenCalledWith(expect.objectContaining({ teamId: "team-1" }), null);
			expect(result).not.toHaveProperty("password");
		});

		it("creates user without password when not provided", async () => {
			const { service, usersRepository } = createService();

			await service.createUser({ role: ["user"] }, "team-1", ["superadmin"], null);

			const call = (usersRepository.create as jest.Mock).mock.calls[0] as any[];
			expect(call[0].password).toBeUndefined();
		});

		it("defaults to empty roles when userData.role is undefined", async () => {
			const { service } = createService();

			// No role provided, targetRoles defaults to [] via ?? [], loop doesn't execute, no permission error
			const result = await service.createUser({ password: "pass" }, "team-1", ["user"], null);

			expect(result).toBeDefined();
		});

		it("throws when actor cannot manage the target role", async () => {
			const { service } = createService();

			await expect(service.createUser({ role: ["superadmin"] }, "team-1", ["admin"], null)).rejects.toMatchObject({
				definition: userErrors.roleAboveCaller,
			});
		});
	});

	// ── loginUser ───────────────────────────────────────────────────────────

	describe("loginUser", () => {
		it("answers an unknown email like a wrong password, after comparing a hash", async () => {
			const { service, usersRepository } = createService();
			const bcrypt = (await import("bcryptjs")).default;
			const compare = jest.spyOn(bcrypt, "compare");
			(usersRepository.findByEmailOrNull as jest.Mock).mockResolvedValue(null);

			await expect(service.loginUser("unknown@example.com", "any-password")).rejects.toMatchObject({ definition: userErrors.invalidCredentials });

			expect(compare).toHaveBeenCalledWith("any-password", expect.stringMatching(/^\$2[aby]\$10\$.{53}$/));
			compare.mockRestore();
		});

		it("returns user and token on correct password", async () => {
			const { service, usersRepository } = createService();
			const bcrypt = await import("bcryptjs");
			const hashed = bcrypt.hashSync("correct-password", 10);
			(usersRepository.findByEmailOrNull as jest.Mock).mockResolvedValue(makeUser({ password: hashed }));

			const result = await service.loginUser("test@example.com", "correct-password");

			expect(result.token).toBe("jwt-token-123");
			expect(result.user).not.toHaveProperty("password");
		});

		it("throws on incorrect password", async () => {
			const { service, usersRepository } = createService();
			const bcrypt = await import("bcryptjs");
			const hashed = bcrypt.hashSync("correct-password", 10);
			(usersRepository.findByEmailOrNull as jest.Mock).mockResolvedValue(makeUser({ password: hashed }));

			await expect(service.loginUser("test@example.com", "wrong-password")).rejects.toMatchObject({ definition: userErrors.invalidCredentials });
		});
	});

	// ── editUser ────────────────────────────────────────────────────────────

	describe("editUser", () => {
		it("updates user without password change", async () => {
			const { service, usersRepository } = createService();

			const result = await service.editUser({ firstName: "Updated" }, null, "user-1", "test@example.com");

			expect(result.token).toBeUndefined();
			expect(usersRepository.updateById).toHaveBeenCalledWith("user-1", { firstName: "Updated" }, null);
		});

		it("skips password flow when only password is provided without newPassword", async () => {
			const { service, usersRepository } = createService();

			await service.editUser({ password: "old-pass" }, null, "user-1", "test@example.com");

			expect(usersRepository.findByEmail).not.toHaveBeenCalled();
			expect(usersRepository.updateById).toHaveBeenCalledWith("user-1", expect.objectContaining({ password: "old-pass" }), null);
		});

		it("skips password flow when only newPassword is provided without password", async () => {
			const { service, usersRepository } = createService();

			await service.editUser({ newPassword: "new-pass" } as any, null, "user-1", "test@example.com");

			expect(usersRepository.findByEmail).not.toHaveBeenCalled();
		});

		it("changes password when old and new password provided", async () => {
			const { service, usersRepository, recoveryTokensRepository } = createService();
			const bcrypt = await import("bcryptjs");
			const hashed = bcrypt.hashSync("old-password", 10);
			(usersRepository.findByEmail as jest.Mock).mockResolvedValue(makeUser({ password: hashed }));

			const result = await service.editUser({ password: "old-password", newPassword: "new-password" }, null, "user-1", "test@example.com");

			expect(result.token).toBe("jwt-token-123");
			expect(usersRepository.updateById).toHaveBeenCalledWith("user-1", expect.objectContaining({ email: "test@example.com" }), null);
			expect(recoveryTokensRepository.deleteManyByEmail).toHaveBeenCalledWith("test@example.com");
			const call = (usersRepository.updateById as jest.Mock).mock.calls[0] as any[];
			expect(call[1].newPassword).toBeUndefined();
			expect(call[1].password).not.toBe("old-password");
			expect(call[1].passwordChangedAt).toEqual(expect.any(String));
		});

		it("throws when current password is incorrect", async () => {
			const { service, usersRepository } = createService();
			const bcrypt = await import("bcryptjs");
			const hashed = bcrypt.hashSync("actual-password", 10);
			(usersRepository.findByEmail as jest.Mock).mockResolvedValue(makeUser({ password: hashed }));

			await expect(service.editUser({ password: "wrong-password", newPassword: "new-pass" }, null, "user-1", "test@example.com")).rejects.toThrow(
				"Incorrect current password"
			);
		});
	});

	// ── registerUser concurrency ────────────────────────────────────────────

	describe("registerUser while another registration is running", () => {
		it("rejects the second registration and creates one user", async () => {
			const { service, usersRepository } = createService();

			const first = service.registerUser({ email: "first@example.com", password: "password123" }, "invite-token", "", null);
			const second = service.registerUser({ email: "second@example.com", password: "password123" }, "invite-token", "", null);

			await expect(second).rejects.toMatchObject({ definition: userErrors.registrationInProgress });
			await expect(first).resolves.toMatchObject({ user: expect.anything() });
			expect(usersRepository.create).toHaveBeenCalledTimes(1);
		});

		it("accepts a registration after the previous one finished", async () => {
			const { service, usersRepository } = createService();

			await service.registerUser({ email: "first@example.com", password: "password123" }, "invite-token", "", null);
			await service.registerUser({ email: "second@example.com", password: "password123" }, "invite-token", "", null);

			expect(usersRepository.create).toHaveBeenCalledTimes(2);
		});

		it("accepts a registration after the previous one failed", async () => {
			const { service, usersRepository } = createService();
			(usersRepository.create as jest.Mock).mockRejectedValueOnce(new Error("create failed"));

			await expect(service.registerUser({ email: "first@example.com", password: "password123" }, "invite-token", "", null)).rejects.toThrow(
				"create failed"
			);
			const result = await service.registerUser({ email: "second@example.com", password: "password123" }, "invite-token", "", null);

			expect(result.user).toBeDefined();
		});
	});

	// ── checkSuperadminExists ───────────────────────────────────────────────

	describe("checkSuperadminExists", () => {
		it("delegates to repository", async () => {
			const { service, usersRepository } = createService();

			const result = await service.checkSuperadminExists();

			expect(result).toBe(true);
			expect(usersRepository.findSuperAdmin).toHaveBeenCalled();
		});
	});

	// ── getSetupState ───────────────────────────────────────────────────────

	describe("getSetupState", () => {
		const createSetupStateService = (superAdminExists: boolean, setupToken: string | null) => {
			const context = createService({
				settingsService: {
					getSettings: jest.fn().mockReturnValue({ ...makeAppSettings(), setupToken }),
				},
			});
			(context.usersRepository.findSuperAdmin as jest.Mock).mockResolvedValue(superAdminExists);
			return context;
		};

		it("reports an existing superadmin and no token requirement", async () => {
			const { service } = createSetupStateService(true, "correct-setup-token");

			const result = await service.getSetupState();

			expect(result).toEqual({ superAdminExists: true, setupTokenRequired: false });
		});

		it("requires no token when none is configured", async () => {
			const { service } = createSetupStateService(false, null);

			const result = await service.getSetupState();

			expect(result).toEqual({ superAdminExists: false, setupTokenRequired: false });
		});

		it("requires a token when one is configured and no superadmin exists", async () => {
			const { service } = createSetupStateService(false, "correct-setup-token");

			const result = await service.getSetupState();

			expect(result).toEqual({ superAdminExists: false, setupTokenRequired: true });
		});
	});

	// ── requestRecovery ─────────────────────────────────────────────────────

	describe("requestRecovery", () => {
		const flush = () => new Promise((resolve) => setImmediate(resolve));

		it("creates recovery token and sends email", async () => {
			const { service, recoveryTokensRepository, emailService } = createService();

			await service.requestRecovery("test@example.com");
			await flush();

			expect(recoveryTokensRepository.deleteManyByEmail).toHaveBeenCalledWith("test@example.com");
			expect(recoveryTokensRepository.create).toHaveBeenCalledWith("test@example.com");
			expect(emailService.buildEmail).toHaveBeenCalledWith("passwordResetTemplate", {
				name: "Test",
				email: "test@example.com",
				url: "http://localhost:5173/set-new-password/recovery-token-123",
			});
			expect(emailService.sendEmail).toHaveBeenCalledWith("test@example.com", "Checkmate Password Reset", expect.any(String));
		});

		it("answers an unknown email the same way and sends nothing", async () => {
			const { service, usersRepository, recoveryTokensRepository, emailService } = createService();
			(usersRepository.findByEmailOrNull as jest.Mock).mockResolvedValue(null);

			await expect(service.requestRecovery("unknown@example.com")).resolves.toBeUndefined();
			await flush();

			expect(recoveryTokensRepository.create).not.toHaveBeenCalled();
			expect(emailService.sendEmail).not.toHaveBeenCalled();
		});

		it("does not wait for the mail server", async () => {
			const { service } = createService({
				emailService: {
					buildEmail: jest.fn().mockResolvedValue("<html>Reset</html>"),
					sendEmail: jest.fn(() => new Promise(() => {})),
					assertConfigured: jest.fn().mockResolvedValue(undefined),
				},
			});

			await expect(service.requestRecovery("test@example.com")).resolves.toBeUndefined();
		});

		it.each([
			[
				"the email cannot be sent",
				{
					buildEmail: jest.fn().mockResolvedValue("<html>Reset</html>"),
					sendEmail: jest.fn().mockRejectedValue(new Error("SMTP auth failed")),
					assertConfigured: jest.fn().mockResolvedValue(undefined),
				},
			],
			[
				"the email cannot be built",
				{ buildEmail: jest.fn().mockResolvedValue(null), sendEmail: jest.fn(), assertConfigured: jest.fn().mockResolvedValue(undefined) },
			],
		])("logs it when %s", async (_label, emailService) => {
			const { service, logger } = createService({ emailService });

			await service.requestRecovery("test@example.com");
			await flush();

			expect(logger.error).toHaveBeenCalledWith(expect.objectContaining({ userId: "user-1" }), "Failed to send password recovery email");
		});

		it("rejects before looking up the user when email is not configured", async () => {
			const { service, usersRepository, emailService } = createService();
			(emailService.assertConfigured as jest.Mock).mockRejectedValue(new AppError(emailErrors.notConfigured, { service: "EmailService" }));

			await expect(service.requestRecovery("test@example.com")).rejects.toMatchObject({ definition: emailErrors.notConfigured });
			expect(usersRepository.findByEmailOrNull).not.toHaveBeenCalled();
		});
	});

	// ── validateRecovery ────────────────────────────────────────────────────

	describe("validateRecovery", () => {
		it("delegates to repository findByToken", async () => {
			const { service, recoveryTokensRepository } = createService();

			await service.validateRecovery("recovery-token-123");

			expect(recoveryTokensRepository.findByToken).toHaveBeenCalledWith("recovery-token-123");
		});
	});

	// ── resetPassword ───────────────────────────────────────────────────────

	describe("resetPassword", () => {
		it("resets password and returns user with token", async () => {
			const { service, usersRepository, recoveryTokensRepository } = createService();
			// Ensure old password doesn't match new one (bcrypt.compare returns false)
			(usersRepository.findByEmail as jest.Mock).mockResolvedValue(makeUser({ password: "$2a$10$differenthash" }));

			const result = await service.resetPassword("new-password", "recovery-token-123");

			expect(recoveryTokensRepository.findByToken).toHaveBeenCalledWith("recovery-token-123");
			expect(usersRepository.updateById).toHaveBeenCalledWith(
				"user-1",
				expect.objectContaining({ password: expect.any(String), passwordChangedAt: expect.any(String) }),
				null
			);
			expect(recoveryTokensRepository.deleteManyByEmail).toHaveBeenCalledWith("test@example.com");
			expect(result.token).toBe("jwt-token-123");
			expect(result.user).not.toHaveProperty("password");
		});

		it("throws when new password matches old password", async () => {
			const { service, usersRepository } = createService();
			const bcrypt = await import("bcryptjs");
			const hashed = bcrypt.hashSync("same-password", 10);
			(usersRepository.findByEmail as jest.Mock).mockResolvedValue(makeUser({ password: hashed }));

			await expect(service.resetPassword("same-password", "recovery-token-123")).rejects.toMatchObject({ definition: userErrors.passwordUnchanged });
		});
	});

	// ── deleteUser ──────────────────────────────────────────────────────────

	describe("deleteUser", () => {
		it("deletes user and cleans up monitor jobs for superadmin", async () => {
			const { service, usersRepository, scheduler, monitorsRepository } = createService();

			await service.deleteUser({ userId: "user-1", teamId: "team-1", roles: ["superadmin"] });

			expect(monitorsRepository.findByTeamId).toHaveBeenCalledWith("team-1", {}, { includeRecentChecks: false });
			expect(scheduler.deleteJob).toHaveBeenCalledTimes(2);
			expect(usersRepository.deleteById).toHaveBeenCalledWith("user-1");
		});

		it("handles null monitors for superadmin gracefully", async () => {
			const { service, usersRepository, scheduler } = createService({
				monitorsRepository: { findByTeamId: jest.fn().mockResolvedValue(null) },
			});

			await service.deleteUser({ userId: "user-1", teamId: "team-1", roles: ["superadmin"] });

			expect(scheduler.deleteJob).not.toHaveBeenCalled();
			expect(usersRepository.deleteById).toHaveBeenCalledWith("user-1");
		});

		it("skips monitor cleanup for non-superadmin", async () => {
			const { service, usersRepository, monitorsRepository } = createService();

			await service.deleteUser({ userId: "user-1", teamId: "team-1", roles: ["user"] });

			expect(monitorsRepository.findByTeamId).not.toHaveBeenCalled();
			expect(usersRepository.deleteById).toHaveBeenCalledWith("user-1");
		});

		it("throws when deleting a demo user", async () => {
			const { service } = createService();

			await expect(service.deleteUser({ userId: "user-1", teamId: "team-1", roles: ["demo"] })).rejects.toThrow("Demo user cannot be deleted");
		});
	});

	// ── deleteUserById ──────────────────────────────────────────────────────

	describe("deleteUserById", () => {
		it("deletes target user when actor has permission", async () => {
			const { service, usersRepository, logger } = createService();

			await service.deleteUserById({ actorId: "admin-1", actorTeamId: "team-1", actorRoles: ["superadmin"], targetUserId: "user-1" });

			expect(usersRepository.deleteById).toHaveBeenCalledWith("user-1");
			expect(logger.info).toHaveBeenCalledWith({ userId: "user-1", actorId: "admin-1" }, "User deleted");
		});

		it("throws when actor tries to delete themselves", async () => {
			const { service } = createService();

			await expect(
				service.deleteUserById({ actorId: "user-1", actorTeamId: "team-1", actorRoles: ["superadmin"], targetUserId: "user-1" })
			).rejects.toThrow("Cannot delete your own account from here");
		});

		it("throws when target is on a different team", async () => {
			const { service, usersRepository } = createService();
			(usersRepository.findById as jest.Mock).mockResolvedValue(makeUserResponse({ teamId: "team-other" }));

			await expect(
				service.deleteUserById({ actorId: "admin-1", actorTeamId: "team-1", actorRoles: ["superadmin"], targetUserId: "user-1" })
			).rejects.toMatchObject({ definition: userErrors.notOnTeam });
		});

		it("throws when target is a demo user", async () => {
			const { service, usersRepository } = createService();
			(usersRepository.findById as jest.Mock).mockResolvedValue(makeUserResponse({ role: ["demo"] }));

			await expect(
				service.deleteUserById({ actorId: "admin-1", actorTeamId: "team-1", actorRoles: ["superadmin"], targetUserId: "user-1" })
			).rejects.toThrow("Demo user cannot be deleted");
		});

		it("throws when actor lacks permission to manage target role", async () => {
			const { service, usersRepository } = createService();
			(usersRepository.findById as jest.Mock).mockResolvedValue(makeUserResponse({ role: ["superadmin"] }));

			await expect(
				service.deleteUserById({ actorId: "admin-1", actorTeamId: "team-1", actorRoles: ["admin"], targetUserId: "user-1" })
			).rejects.toMatchObject({ definition: userErrors.roleAboveCaller });
		});
	});

	// ── getAllUsers ──────────────────────────────────────────────────────────

	describe("getAllUsers", () => {
		it("delegates to repository", async () => {
			const { service, usersRepository } = createService();

			const result = await service.getAllUsers();

			expect(result).toEqual([makeUserResponse()]);
			expect(usersRepository.findAll).toHaveBeenCalled();
		});
	});

	// ── getUserById ─────────────────────────────────────────────────────────

	describe("getUserById", () => {
		it("returns user for admin", async () => {
			const { service, usersRepository } = createService();

			const result = await service.getUserById(["admin"], "user-1");

			expect(result).toEqual(makeUserResponse());
			expect(usersRepository.findById).toHaveBeenCalledWith("user-1");
		});

		it("returns user for superadmin", async () => {
			const { service } = createService();

			const result = await service.getUserById(["superadmin"], "user-1");

			expect(result).toEqual(makeUserResponse());
		});
	});

	// ── editUserById ────────────────────────────────────────────────────────

	describe("editUserById", () => {
		it("delegates to repository", async () => {
			const { service, usersRepository } = createService();

			await service.editUserById("user-1", { firstName: "New" });

			expect(usersRepository.updateById).toHaveBeenCalledWith("user-1", { firstName: "New" }, null);
		});
	});

	// ── setPasswordByUserId ─────────────────────────────────────────────────

	describe("setPasswordByUserId", () => {
		it("hashes and sets password", async () => {
			const { service, usersRepository, recoveryTokensRepository } = createService();

			const result = await service.setPasswordByUserId("user-1", "new-password");

			expect(usersRepository.updateById).toHaveBeenCalledWith(
				"user-1",
				expect.objectContaining({ password: expect.any(String), passwordChangedAt: expect.any(String) }),
				null
			);
			// Ensure the stored password is hashed, not plaintext
			const call = (usersRepository.updateById as jest.Mock).mock.calls[0] as any[];
			expect(call[1].password).not.toBe("new-password");
			expect(recoveryTokensRepository.deleteManyByEmail).toHaveBeenCalledWith("test@example.com");
			expect(result).toEqual(makeUserResponse());
		});
	});

	describe("markNotificationsSeen", () => {
		it("sets the time to now on the given user and returns the updated user", async () => {
			jest.useFakeTimers({ now: new Date("2026-12-05T10:15:30.000Z") });
			const { service, usersRepository } = createService();
			const updated = makeUserResponse({ notificationsSeenAt: "2026-12-05T10:15:30.000Z" });
			(usersRepository.updateById as jest.Mock).mockResolvedValue(updated);

			const result = await service.markNotificationsSeen("user-1");

			jest.useRealTimers();
			expect(usersRepository.updateById).toHaveBeenCalledWith("user-1", { notificationsSeenAt: "2026-12-05T10:15:30.000Z" });
			expect(result).toEqual(updated);
		});
	});
});
