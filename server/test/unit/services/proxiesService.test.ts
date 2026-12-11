import { describe, expect, it, jest } from "@jest/globals";
import { ProxiesService } from "../../../src/domain/proxies/proxy.service.ts";
import type { Proxy } from "../../../src/domain/proxies/proxy.type.ts";

// ── Helpers ──────────────────────────────────────────────────────────────────

const createProxiesRepo = () => ({
	create: jest.fn(),
	findAll: jest.fn(),
	findById: jest.fn(),
	findByIdOrNull: jest.fn(),
	findByTeamId: jest.fn(),
	findPasswordById: jest.fn(),
	updateById: jest.fn(),
	deleteById: jest.fn(),
});

const createMonitorsRepo = () => ({
	findMonitorCountByProxyId: jest.fn(),
});

const createSettingsService = () => ({
	getDBSettings: jest.fn(),
});

const createService = () => {
	const proxiesRepository = createProxiesRepo();
	const monitorsRepository = createMonitorsRepo();
	const settingsService = createSettingsService();

	(monitorsRepository.findMonitorCountByProxyId as jest.Mock).mockResolvedValue(0);
	(settingsService.getDBSettings as jest.Mock).mockResolvedValue({ globalProxyId: null });

	const service = new ProxiesService(proxiesRepository as any, monitorsRepository as any, settingsService as any);

	return { service, proxiesRepository, monitorsRepository, settingsService };
};

const makeProxy = (overrides?: Partial<Proxy>): Proxy =>
	({
		id: "proxy-1",
		teamId: "team-1",
		name: "Egress proxy",
		protocol: "http",
		host: "proxy.internal",
		port: 3128,
		username: "user",
		passwordSet: true,
		createdAt: "2026-01-01T00:00:00Z",
		updatedAt: "2026-01-01T00:00:00Z",
		...overrides,
	}) as Proxy;

// ── Tests ────────────────────────────────────────────────────────────────────

describe("ProxiesService", () => {
	describe("createProxy", () => {
		it("sets teamId and delegates to repository", async () => {
			const { service, proxiesRepository } = createService();
			(proxiesRepository.create as jest.Mock).mockResolvedValue(makeProxy());

			await service.createProxy({ name: "Egress proxy", protocol: "http", host: "proxy.internal", port: 3128 }, "team-1");

			expect(proxiesRepository.create).toHaveBeenCalledWith(expect.objectContaining({ teamId: "team-1", name: "Egress proxy" }));
		});

		it("returns the repository's proxy", async () => {
			const { service, proxiesRepository } = createService();
			const stored = makeProxy();
			(proxiesRepository.create as jest.Mock).mockResolvedValue(stored);

			const result = await service.createProxy({ name: "Egress proxy", password: "secret" }, "team-1");

			expect(result).toBe(stored);
		});

		it("writes a password with passwordSet true", async () => {
			const { service, proxiesRepository } = createService();
			(proxiesRepository.create as jest.Mock).mockResolvedValue(makeProxy());

			await service.createProxy({ name: "Egress proxy", password: "secret" }, "team-1");

			const created = (proxiesRepository.create as jest.Mock).mock.calls[0][0] as Partial<Proxy>;
			expect(created.password).toBe("secret");
			expect(created.passwordSet).toBe(true);
		});

		it.each([
			["no password", {}],
			["an empty password", { password: "" }],
			["a password of only spaces", { password: "   " }],
		])("writes passwordSet false and no password for %s", async (_label, fields) => {
			const { service, proxiesRepository } = createService();
			(proxiesRepository.create as jest.Mock).mockResolvedValue(makeProxy({ passwordSet: false }));

			await service.createProxy({ name: "Egress proxy", ...fields }, "team-1");

			const created = (proxiesRepository.create as jest.Mock).mock.calls[0][0] as Partial<Proxy>;
			expect(created).not.toHaveProperty("password");
			expect(created.passwordSet).toBe(false);
		});

		it("does not let a caller's passwordSet stand without a password", async () => {
			const { service, proxiesRepository } = createService();
			(proxiesRepository.create as jest.Mock).mockResolvedValue(makeProxy({ passwordSet: false }));

			await service.createProxy({ name: "Egress proxy", passwordSet: true }, "team-1");

			const created = (proxiesRepository.create as jest.Mock).mock.calls[0][0] as Partial<Proxy>;
			expect(created.passwordSet).toBe(false);
		});

		it("strips blank credentials before creating", async () => {
			const { service, proxiesRepository } = createService();
			(proxiesRepository.create as jest.Mock).mockResolvedValue(makeProxy({ username: undefined, passwordSet: false }));

			await service.createProxy({ name: "Egress proxy", username: "", password: "" }, "team-1");

			const created = (proxiesRepository.create as jest.Mock).mock.calls[0][0] as Partial<Proxy>;
			expect(created).not.toHaveProperty("username");
			expect(created).not.toHaveProperty("password");
		});
	});

	describe("getProxy", () => {
		it("returns the repository's proxy", async () => {
			const { service, proxiesRepository } = createService();
			const stored = makeProxy();
			(proxiesRepository.findById as jest.Mock).mockResolvedValue(stored);

			const result = await service.getProxy("proxy-1", "team-1");

			expect(proxiesRepository.findById).toHaveBeenCalledWith("proxy-1", "team-1");
			expect(result).toBe(stored);
		});

		it("never asks the repository for the password", async () => {
			const { service, proxiesRepository } = createService();
			(proxiesRepository.findById as jest.Mock).mockResolvedValue(makeProxy());

			await service.getProxy("proxy-1", "team-1");

			expect(proxiesRepository.findPasswordById).not.toHaveBeenCalled();
		});
	});

	describe("getProxies", () => {
		it("returns every proxy the repository lists", async () => {
			const { service, proxiesRepository } = createService();
			const stored = [makeProxy(), makeProxy({ id: "proxy-2", teamId: "team-2", passwordSet: false })];
			(proxiesRepository.findAll as jest.Mock).mockResolvedValue(stored);

			const result = await service.getProxies();

			expect(proxiesRepository.findAll).toHaveBeenCalledWith();
			expect(result).toBe(stored);
		});
	});

	describe("getProxySummary", () => {
		it("looks up without a team filter and returns only display fields", async () => {
			const { service, proxiesRepository } = createService();
			(proxiesRepository.findByIdOrNull as jest.Mock).mockResolvedValue(makeProxy());

			const result = await service.getProxySummary("proxy-1");

			expect(proxiesRepository.findByIdOrNull).toHaveBeenCalledWith("proxy-1");
			expect(result).toEqual({ id: "proxy-1", name: "Egress proxy", host: "proxy.internal", port: 3128 });
		});

		it("returns null when the proxy does not exist", async () => {
			const { service, proxiesRepository } = createService();
			(proxiesRepository.findByIdOrNull as jest.Mock).mockResolvedValue(null);

			const result = await service.getProxySummary("missing");

			expect(result).toBeNull();
		});
	});

	describe("getProxiesByTeamId", () => {
		it("returns the team's proxies from the repository", async () => {
			const { service, proxiesRepository } = createService();
			const stored = [makeProxy(), makeProxy({ id: "proxy-2", passwordSet: false })];
			(proxiesRepository.findByTeamId as jest.Mock).mockResolvedValue(stored);

			const result = await service.getProxiesByTeamId("team-1");

			expect(proxiesRepository.findByTeamId).toHaveBeenCalledWith("team-1");
			expect(result).toBe(stored);
		});
	});

	describe("updateProxy", () => {
		it.each([
			["no password", {}],
			["an empty password", { password: "" }],
			["a password of only spaces", { password: "   " }],
			["an empty password with clearPassword false", { password: "", clearPassword: false }],
		])("keeps the stored password and its flag for %s", async (_label, fields) => {
			const { service, proxiesRepository } = createService();
			(proxiesRepository.updateById as jest.Mock).mockResolvedValue(makeProxy());

			await service.updateProxy("proxy-1", "team-1", { name: "Renamed", ...fields });

			const [, , patch, options] = (proxiesRepository.updateById as jest.Mock).mock.calls[0];
			expect(patch).not.toHaveProperty("password");
			expect(patch).not.toHaveProperty("passwordSet");
			expect(patch.name).toBe("Renamed");
			expect(options).toEqual({ unsetPassword: false, unsetUsername: false });
		});

		it("keeps the stored username when the patch has a blank one", async () => {
			const { service, proxiesRepository } = createService();
			(proxiesRepository.updateById as jest.Mock).mockResolvedValue(makeProxy());

			await service.updateProxy("proxy-1", "team-1", { name: "Renamed", username: "" });

			const patch = (proxiesRepository.updateById as jest.Mock).mock.calls[0][2] as Partial<Proxy>;
			expect(patch).not.toHaveProperty("username");
		});

		it("writes a new password with passwordSet true", async () => {
			const { service, proxiesRepository } = createService();
			(proxiesRepository.updateById as jest.Mock).mockResolvedValue(makeProxy());

			await service.updateProxy("proxy-1", "team-1", { password: "next" });

			const [, , patch, options] = (proxiesRepository.updateById as jest.Mock).mock.calls[0];
			expect(patch.password).toBe("next");
			expect(patch.passwordSet).toBe(true);
			expect(options).toEqual({ unsetPassword: false, unsetUsername: false });
		});

		it("writes a new password sent with clearPassword false", async () => {
			const { service, proxiesRepository } = createService();
			(proxiesRepository.updateById as jest.Mock).mockResolvedValue(makeProxy());

			await service.updateProxy("proxy-1", "team-1", { password: "next", clearPassword: false });

			const [, , patch, options] = (proxiesRepository.updateById as jest.Mock).mock.calls[0];
			expect(patch.password).toBe("next");
			expect(patch.passwordSet).toBe(true);
			expect(options).toEqual({ unsetPassword: false, unsetUsername: false });
		});

		it("clears the password with passwordSet false and the unset option", async () => {
			const { service, proxiesRepository } = createService();
			(proxiesRepository.updateById as jest.Mock).mockResolvedValue(makeProxy({ passwordSet: false }));

			await service.updateProxy("proxy-1", "team-1", { clearPassword: true });

			const [, , patch, options] = (proxiesRepository.updateById as jest.Mock).mock.calls[0];
			expect(patch).not.toHaveProperty("password");
			expect(patch.passwordSet).toBe(false);
			expect(options).toEqual({ unsetPassword: true, unsetUsername: false });
		});

		it("maps clear flags to unset options and keeps them out of the patch", async () => {
			const { service, proxiesRepository } = createService();
			(proxiesRepository.updateById as jest.Mock).mockResolvedValue(makeProxy({ username: undefined, passwordSet: false }));

			await service.updateProxy("proxy-1", "team-1", { name: "Renamed", clearPassword: true, clearUsername: true });

			const [, , patch, options] = (proxiesRepository.updateById as jest.Mock).mock.calls[0];
			expect(patch).not.toHaveProperty("clearPassword");
			expect(patch).not.toHaveProperty("clearUsername");
			expect(options).toEqual({ unsetPassword: true, unsetUsername: true });
		});

		it("leaves the password flag alone when only the username is cleared", async () => {
			const { service, proxiesRepository } = createService();
			(proxiesRepository.updateById as jest.Mock).mockResolvedValue(makeProxy({ username: undefined }));

			await service.updateProxy("proxy-1", "team-1", { clearUsername: true });

			const [, , patch, options] = (proxiesRepository.updateById as jest.Mock).mock.calls[0];
			expect(patch).not.toHaveProperty("passwordSet");
			expect(options).toEqual({ unsetPassword: false, unsetUsername: true });
		});

		it("returns the repository's proxy", async () => {
			const { service, proxiesRepository } = createService();
			const stored = makeProxy();
			(proxiesRepository.updateById as jest.Mock).mockResolvedValue(stored);

			const result = await service.updateProxy("proxy-1", "team-1", { name: "Renamed" });

			expect(result).toBe(stored);
		});
	});

	describe("deleteProxy", () => {
		it("deletes when unreferenced and returns the repository's proxy", async () => {
			const { service, proxiesRepository } = createService();
			const stored = makeProxy();
			(proxiesRepository.deleteById as jest.Mock).mockResolvedValue(stored);

			const result = await service.deleteProxy("proxy-1", "team-1");

			expect(proxiesRepository.deleteById).toHaveBeenCalledWith("proxy-1", "team-1");
			expect(result).toBe(stored);
		});

		it("rejects with 409 when monitors reference the proxy", async () => {
			const { service, proxiesRepository, monitorsRepository } = createService();
			(monitorsRepository.findMonitorCountByProxyId as jest.Mock).mockResolvedValue(3);

			await expect(service.deleteProxy("proxy-1", "team-1")).rejects.toMatchObject({ status: 409 });
			expect(proxiesRepository.deleteById).not.toHaveBeenCalled();
		});

		it("rejects with 409 when the proxy is the global proxy", async () => {
			const { service, proxiesRepository, settingsService } = createService();
			(settingsService.getDBSettings as jest.Mock).mockResolvedValue({ globalProxyId: "proxy-1" });

			await expect(service.deleteProxy("proxy-1", "team-1")).rejects.toMatchObject({ status: 409 });
			expect(proxiesRepository.deleteById).not.toHaveBeenCalled();
		});
	});
});
