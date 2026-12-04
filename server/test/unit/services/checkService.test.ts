import { describe, expect, it, jest } from "@jest/globals";
import { CheckService } from "../../../src/domain/checks/check.service.ts";
import { createMockLogger } from "../../helpers/createMockLogger.ts";
import type { IChecksRepository } from "../../../src/domain/checks/check.repository.interface.ts";
import type { ICheckRollupsRepository } from "../../../src/domain/check-rollups/check-rollup.repository.interface.ts";
import type { IGeoChecksRepository } from "../../../src/domain/geo-checks/geo-check.repository.interface.ts";
import type { IMonitorsRepository } from "../../../src/domain/monitors/monitor.repository.interface.ts";
import type { MonitorStatusResponse, HardwareStatusPayload, PageSpeedStatusPayload } from "../../../src/types/network.ts";

// ── Helpers ──────────────────────────────────────────────────────────────────

const createMonitorsRepo = () =>
	({
		findById: jest.fn().mockResolvedValue({}),
	}) as unknown as jest.Mocked<IMonitorsRepository>;

const createChecksRepo = () =>
	({
		createChecks: jest.fn().mockImplementation((checks: unknown) => Promise.resolve(checks)),
		findByMonitorId: jest.fn().mockResolvedValue({ checks: [], count: 0 }),
		findByTeamId: jest.fn().mockResolvedValue({ checks: [], count: 0 }),
		findSummaryByTeamId: jest.fn().mockResolvedValue({}),
		deleteByMonitorId: jest.fn().mockResolvedValue(5),
		deleteByTeamId: jest.fn().mockResolvedValue(10),
		deleteOlderThan: jest.fn().mockResolvedValue(3),
		setExpireAfterSeconds: jest.fn().mockResolvedValue(true),
	}) as unknown as jest.Mocked<IChecksRepository>;

const createCheckRollupsRepo = () =>
	({
		deleteByMonitorId: jest.fn().mockResolvedValue(2),
		deleteByTeamId: jest.fn().mockResolvedValue(4),
		deleteOlderThan: jest.fn().mockResolvedValue(0),
	}) as unknown as jest.Mocked<ICheckRollupsRepository>;

const createGeoChecksRepo = () =>
	({
		deleteOlderThan: jest.fn().mockResolvedValue(0),
		setExpireAfterSeconds: jest.fn().mockResolvedValue(true),
	}) as unknown as jest.Mocked<IGeoChecksRepository>;

const createService = () => {
	const logger = createMockLogger();
	const monitorsRepository = createMonitorsRepo();
	const checksRepository = createChecksRepo();
	const checkRollupsRepository = createCheckRollupsRepo();
	const geoChecksRepository = createGeoChecksRepo();
	const service = new CheckService(monitorsRepository, logger as any, checksRepository, checkRollupsRepository, geoChecksRepository);
	return { service, logger, monitorsRepository, checksRepository, checkRollupsRepository, geoChecksRepository };
};

const makeStatusResponse = (overrides?: Partial<MonitorStatusResponse>): MonitorStatusResponse =>
	({
		monitorId: "mon-1",
		teamId: "team-1",
		type: "http",
		status: true,
		code: 200,
		message: "OK",
		responseTime: 100,
		...overrides,
	}) as MonitorStatusResponse;

// ── Tests ────────────────────────────────────────────────────────────────────

describe("CheckService", () => {
	// ── toCheck ──────────────────────────────────────────────────────────────

	describe("toCheck", () => {
		it("builds a basic HTTP check with correct fields", () => {
			const { service } = createService();
			const check = service.toCheck(makeStatusResponse());

			expect(check).toBeDefined();
			expect(check!.metadata).toEqual({ monitorId: "mon-1", teamId: "team-1", type: "http" });
			expect(check!.status).toBe(true);
			expect(check!.statusCode).toBe(200);
			expect(check!.responseTime).toBe(100);
			expect(check!.message).toBe("OK");
			expect(check!.id).toBeDefined();
			expect(check!.createdAt).toBeDefined();
		});

		it("defaults responseTime to 0 when falsy", () => {
			const { service } = createService();
			const check = service.toCheck(makeStatusResponse({ responseTime: undefined }));
			expect(check!.responseTime).toBe(0);
		});

		it("includes timings when provided", () => {
			const timings = { start: 0, socket: 10, lookup: 20 };
			const { service } = createService();
			const check = service.toCheck(makeStatusResponse({ timings } as any));
			expect(check!.timings).toBe(timings);
		});

		// ── PageSpeed ────────────────────────────────────────────────────────

		describe("pagespeed type", () => {
			it("extracts category scores and audits from lighthouse result", () => {
				const payload: PageSpeedStatusPayload = {
					lighthouseResult: {
						categories: {
							accessibility: { score: 0.9 },
							"best-practices": { score: 0.8 },
							seo: { score: 0.95 },
							performance: { score: 0.7 },
						},
						audits: {
							"cumulative-layout-shift": { id: "cls", title: "CLS", score: 0.1, displayValue: "0.1", numericValue: 0.1, numericUnit: "unitless" },
							"speed-index": { id: "si", title: "SI", score: 0.5, displayValue: "3.0s", numericValue: 3000, numericUnit: "millisecond" },
							"first-contentful-paint": { id: "fcp", title: "FCP", score: 0.8 },
							"largest-contentful-paint": { id: "lcp", title: "LCP", score: 0.6 },
							"total-blocking-time": { id: "tbt", title: "TBT", score: 0.9 },
						},
					},
				} as any;

				const { service } = createService();
				const check = service.toCheck(makeStatusResponse({ type: "pagespeed", payload } as any));

				expect(check!.accessibility).toBe(90);
				expect(check!.bestPractices).toBe(80);
				expect(check!.seo).toBe(95);
				expect(check!.performance).toBe(70);
				expect(check!.audits!.cls).toEqual(expect.objectContaining({ id: "cls", score: 0.1, numericValue: 0.1 }));
				expect(check!.audits!.si).toEqual(expect.objectContaining({ id: "si", numericValue: 3000 }));
				expect(check!.audits!.fcp).toEqual(expect.objectContaining({ id: "fcp" }));
			});

			it("returns undefined when pagespeed payload is missing", () => {
				const { service, logger } = createService();
				const check = service.toCheck(makeStatusResponse({ type: "pagespeed", payload: undefined } as any));

				expect(check).toBeUndefined();
				expect(logger.warn).toHaveBeenCalledWith("Failed to build check");
			});

			it("defaults categories and audits to empty when lighthouseResult is missing", () => {
				const { service } = createService();
				const check = service.toCheck(makeStatusResponse({ type: "pagespeed", payload: {} } as any));

				expect(check!.accessibility).toBe(0);
				expect(check!.bestPractices).toBe(0);
				expect(check!.seo).toBe(0);
				expect(check!.performance).toBe(0);
				expect(check!.audits!.cls).toBeUndefined();
			});

			it("handles audit with non-number score (string)", () => {
				const payload = {
					lighthouseResult: {
						categories: {},
						audits: {
							"cumulative-layout-shift": { id: "cls", title: "CLS", score: "informative" },
						},
					},
				} as any;
				const { service } = createService();
				const check = service.toCheck(makeStatusResponse({ type: "pagespeed", payload } as any));

				expect(check!.audits!.cls!.score).toBe("informative");
			});

			it("handles audit with null score", () => {
				const payload = {
					lighthouseResult: {
						categories: {},
						audits: {
							"cumulative-layout-shift": { id: "cls", title: "CLS", score: null },
						},
					},
				} as any;
				const { service } = createService();
				const check = service.toCheck(makeStatusResponse({ type: "pagespeed", payload } as any));

				expect(check!.audits!.cls!.score).toBeNull();
			});

			it("handles audit with non-number numericValue", () => {
				const payload = {
					lighthouseResult: {
						categories: {},
						audits: {
							"speed-index": { id: "si", title: "SI", score: 0.5, numericValue: "n/a" },
						},
					},
				} as any;
				const { service } = createService();
				const check = service.toCheck(makeStatusResponse({ type: "pagespeed", payload } as any));

				expect(check!.audits!.si!.numericValue).toBeUndefined();
			});

			it("returns undefined for non-object audit", () => {
				const payload = {
					lighthouseResult: {
						categories: {},
						audits: {
							"cumulative-layout-shift": null,
							"speed-index": "not an object",
						},
					},
				} as any;
				const { service } = createService();
				const check = service.toCheck(makeStatusResponse({ type: "pagespeed", payload } as any));

				expect(check!.audits!.cls).toBeUndefined();
				expect(check!.audits!.si).toBeUndefined();
			});
		});

		// ── Hardware ─────────────────────────────────────────────────────────

		describe("hardware type", () => {
			it("extracts cpu, memory, disk, host, net, and capture from payload", () => {
				const payload: HardwareStatusPayload = {
					data: {
						cpu: { usage_percent: 0.5 },
						memory: { usage_percent: 0.6 },
						disk: [{ device: "/dev/sda", usage_percent: 0.7 }],
						host: { os: "linux" },
						net: [{ name: "eth0" }],
					},
					capture: { screenshot: "base64data" },
				} as any;
				const { service } = createService();
				const check = service.toCheck(makeStatusResponse({ type: "hardware", payload } as any));

				expect(check!.cpu).toEqual({ usage_percent: 0.5 });
				expect(check!.memory).toEqual({ usage_percent: 0.6 });
				expect(check!.disk).toHaveLength(1);
				expect(check!.host).toEqual({ os: "linux" });
				expect(check!.net).toHaveLength(1);
				expect(check!.capture).toEqual({ screenshot: "base64data" });
			});

			it("copies raid arrays from the payload", () => {
				const raid = [
					{
						device: "/dev/md0",
						level: "raid1",
						state: "clean",
						raid_disks: 2,
						degraded_disks: 0,
						sync_action: "idle",
						sync_progress: null,
						members: [
							{ device: "/dev/sda1", state: "in_sync" },
							{ device: "/dev/sdb1", state: "in_sync" },
						],
					},
				];
				const payload = { data: { raid } } as HardwareStatusPayload;
				const { service } = createService();

				const check = service.toCheck(makeStatusResponse({ type: "hardware", payload } as any));

				expect(check!.raid).toEqual(raid);
			});

			it("leaves raid unset when the payload has none", () => {
				const payload = { data: { cpu: { usage_percent: 0.5 } } } as HardwareStatusPayload;
				const { service } = createService();

				const check = service.toCheck(makeStatusResponse({ type: "hardware", payload } as any));

				expect(check!.raid).toBeUndefined();
			});

			describe("values the agent could not read", () => {
				const toHardwareCheck = (payload: unknown) => {
					const { service } = createService();
					return service.toCheck(makeStatusResponse({ type: "hardware", payload } as any))!;
				};

				it("stores null for a cpu value named in errors, and for free_percent with usage_percent", () => {
					const check = toHardwareCheck({
						data: {
							cpu: { physical_core: 4, logical_core: 8, frequency: 4800, current_frequency: 0, temperature: [40], free_percent: 1, usage_percent: 0 },
						},
						errors: [
							{ metric: ["cpu.usage_percent"], err: "sampling failed" },
							{ metric: ["cpu.current_frequency"], err: "not supported" },
						],
					});

					expect(check.cpu).toEqual({
						physical_core: 4,
						logical_core: 8,
						frequency: 4800,
						current_frequency: null,
						temperature: [40],
						free_percent: null,
						usage_percent: null,
					});
				});

				it("stores null for every memory value when one error names them all", () => {
					const check = toHardwareCheck({
						data: { memory: { total_bytes: 0, available_bytes: 0, used_bytes: 0, usage_percent: 0 } },
						errors: [{ metric: ["memory.total_bytes", "memory.available_bytes", "memory.used_bytes", "memory.usage_percent"], err: "no meminfo" }],
					});

					expect(check.memory).toEqual({ total_bytes: null, available_bytes: null, used_bytes: null, usage_percent: null });
				});

				it("stores null for host values the agent reported as unknown", () => {
					const check = toHardwareCheck({
						data: { host: { os: "linux", platform: "ubuntu", kernel_version: "7.0.0", pretty_name: "unknown" } },
						errors: [{ metric: ["host.pretty_name"], err: "no os-release" }],
					});

					expect(check.host).toEqual({ os: "linux", platform: "ubuntu", kernel_version: "7.0.0", pretty_name: null });
				});

				it("keeps a real zero when no error names the field", () => {
					const check = toHardwareCheck({
						data: { cpu: { usage_percent: 0, free_percent: 1 }, memory: { usage_percent: 0 } },
						errors: null,
					});

					expect(check.cpu).toEqual({ usage_percent: 0, free_percent: 1 });
					expect(check.memory).toEqual({ usage_percent: 0 });
				});

				it("keeps the errors list as received", () => {
					const errors = [{ metric: ["cpu.usage_percent"], err: "sampling failed" }];
					const check = toHardwareCheck({ data: { cpu: { usage_percent: 0 } }, errors });

					expect(check.errors).toEqual(errors);
				});

				it("reads field paths from the nested errors format", () => {
					const check = toHardwareCheck({
						data: { cpu: { usage_percent: 0 } },
						errors: { errors: [{ metric: ["cpu.usage_percent"], err: "sampling failed" }] },
					});

					expect(check.cpu).toEqual({ usage_percent: null });
				});

				it("ignores an error that names no field", () => {
					const check = toHardwareCheck({
						data: { cpu: { usage_percent: 0.5 } },
						errors: [{ err: "something else" }],
					});

					expect(check.cpu).toEqual({ usage_percent: 0.5 });
				});

				it("leaves a list unset when the agent sends null for it", () => {
					const check = toHardwareCheck({
						data: { cpu: { usage_percent: 0.5 }, disk: null, net: null, raid: null },
						errors: [{ metric: ["net"], err: "no counters" }],
					});

					expect(check.disk).toBeUndefined();
					expect(check.net).toBeUndefined();
					expect(check.raid).toBeUndefined();
				});
			});

			it("extracts errors from array format", () => {
				const payload = {
					data: {},
					errors: [{ message: "timeout" }],
				} as any;
				const { service } = createService();
				const check = service.toCheck(makeStatusResponse({ type: "hardware", payload } as any));

				expect(check!.errors).toEqual([{ message: "timeout" }]);
			});

			it("extracts errors from nested object format", () => {
				const payload = {
					data: {},
					errors: { errors: [{ message: "nested error" }] },
				} as any;
				const { service } = createService();
				const check = service.toCheck(makeStatusResponse({ type: "hardware", payload } as any));

				expect(check!.errors).toEqual([{ message: "nested error" }]);
			});

			it("handles undefined payload gracefully", () => {
				const { service } = createService();
				const check = service.toCheck(makeStatusResponse({ type: "hardware", payload: undefined } as any));

				expect(check).toBeDefined();
				expect(check!.cpu).toBeUndefined();
				expect(check!.memory).toBeUndefined();
				expect(check!.disk).toBeUndefined();
				expect(check!.errors).toBeUndefined();
			});
		});

		describe("docker type", () => {
			it("extracts containers and containerSummary from payload", () => {
				const payload = {
					containers: [
						{ id: "abc", name: "web", image: "nginx:latest", state: "running", status: "Up 3 hours", health: "healthy" },
						{ id: "def", name: "db", image: "mongo:8.0", state: "exited", status: "Exited (0)", health: "none" },
					],
					summary: { total: 2, running: 1, stopped: 1, unhealthy: 0 },
				} as any;
				const { service } = createService();
				const check = service.toCheck(makeStatusResponse({ type: "docker", payload } as any));

				expect(check!.containers).toHaveLength(2);
				expect(check!.containers![0]).toMatchObject({ id: "abc", state: "running", health: "healthy" });
				expect(check!.containerSummary).toEqual({ total: 2, running: 1, stopped: 1, unhealthy: 0 });
			});

			it("handles a null payload gracefully (down check)", () => {
				const { service } = createService();
				const check = service.toCheck(makeStatusResponse({ type: "docker", payload: null } as any));

				expect(check).toBeDefined();
				expect(check!.containers).toBeUndefined();
				expect(check!.containerSummary).toBeUndefined();
			});
		});
	});

	// ── createChecks ─────────────────────────────────────────────────────────

	describe("createChecks", () => {
		it("delegates to repository", async () => {
			const { service, checksRepository } = createService();
			const checks = [{ id: "c1" }] as any;
			await service.createChecks(checks);
			expect(checksRepository.createChecks).toHaveBeenCalledWith(checks);
		});
	});

	// ── getChecksByMonitor ───────────────────────────────────────────────────

	describe("getChecksByMonitor", () => {
		it("returns checks from repository", async () => {
			const expected = { checks: [{ id: "c1" }], count: 1 };
			const { service, checksRepository } = createService();
			(checksRepository.findByMonitorId as jest.Mock).mockResolvedValue(expected);

			const result = await service.getChecksByMonitor({
				monitorId: "mon-1",
				teamId: "team-1",
				sortOrder: "desc",
				dateRange: "day",
				page: 0,
				rowsPerPage: 10,
			});

			expect(result).toBe(expected);
		});

		it("defaults page to 0 and rowsPerPage to 5 when nullish", async () => {
			const { service, checksRepository } = createService();

			await service.getChecksByMonitor({
				monitorId: "mon-1",
				teamId: "team-1",
				sortOrder: "desc",
				dateRange: "day",
				page: null as any,
				rowsPerPage: null as any,
			});

			expect(checksRepository.findByMonitorId).toHaveBeenCalledWith("mon-1", "desc", "day", 0, 5, undefined, undefined);
		});

		it("passes filter and status parameters", async () => {
			const { service, checksRepository } = createService();

			await service.getChecksByMonitor({
				monitorId: "mon-1",
				teamId: "team-1",
				sortOrder: "asc",
				dateRange: "week",
				page: 2,
				rowsPerPage: 20,
				filter: "resolve",
				status: false,
			});

			expect(checksRepository.findByMonitorId).toHaveBeenCalledWith("mon-1", "asc", "week", 2, 20, false, "resolve");
		});

		it("verifies monitor belongs to team via repository", async () => {
			const { service, monitorsRepository } = createService();

			await service.getChecksByMonitor({
				monitorId: "mon-1",
				teamId: "team-1",
				sortOrder: "desc",
				dateRange: "day",
				page: 0,
				rowsPerPage: 10,
			});

			expect(monitorsRepository.findById).toHaveBeenCalledWith("mon-1", "team-1");
		});
	});

	// ── getChecksByTeam ──────────────────────────────────────────────────────

	describe("getChecksByTeam", () => {
		it("returns checks from repository", async () => {
			const expected = { checks: [], count: 0 };
			const { service, checksRepository } = createService();
			(checksRepository.findByTeamId as jest.Mock).mockResolvedValue(expected);

			const result = await service.getChecksByTeam({ teamId: "team-1", sortOrder: "desc", dateRange: "day", page: 0, rowsPerPage: 10 });

			expect(result).toBe(expected);
		});

		it("defaults page to 0 and rowsPerPage to 5 when nullish", async () => {
			const { service, checksRepository } = createService();

			await service.getChecksByTeam({ teamId: "team-1", sortOrder: "desc", dateRange: "day", page: null as any, rowsPerPage: null as any });

			expect(checksRepository.findByTeamId).toHaveBeenCalledWith("desc", "day", 0, 5, "team-1", undefined);
		});
	});

	// ── getChecksSummaryByTeamId ──────────────────────────────────────────────

	describe("getChecksSummaryByTeamId", () => {
		it("delegates to repository", async () => {
			const summary = { total: 5, up: 4, down: 1 };
			const { service, checksRepository } = createService();
			(checksRepository.findSummaryByTeamId as jest.Mock).mockResolvedValue(summary);

			const result = await service.getChecksSummaryByTeamId({ teamId: "team-1", dateRange: "day" });

			expect(result).toBe(summary);
			expect(checksRepository.findSummaryByTeamId).toHaveBeenCalledWith("team-1", "day", undefined);
		});

		it("passes the monitor through when one is selected", async () => {
			const { service, checksRepository } = createService();

			await service.getChecksSummaryByTeamId({ teamId: "team-1", dateRange: "day", monitorId: "mon-1" });

			expect(checksRepository.findSummaryByTeamId).toHaveBeenCalledWith("team-1", "day", "mon-1");
		});
	});

	// ── deleteChecks ─────────────────────────────────────────────────────────

	describe("deleteChecks", () => {
		it("verifies monitor ownership and deletes", async () => {
			const { service, monitorsRepository, checksRepository } = createService();

			const result = await service.deleteChecks({ monitorId: "mon-1", teamId: "team-1" });

			expect(monitorsRepository.findById).toHaveBeenCalledWith("mon-1", "team-1");
			expect(checksRepository.deleteByMonitorId).toHaveBeenCalledWith("mon-1");
			expect(result).toBe(5);
		});

		it("deletes the monitor's rollups and still returns the check count", async () => {
			const { service, checkRollupsRepository } = createService();

			const result = await service.deleteChecks({ monitorId: "mon-1", teamId: "team-1" });

			expect(checkRollupsRepository.deleteByMonitorId).toHaveBeenCalledWith("mon-1");
			expect(result).toBe(5);
		});
	});

	describe("deleteChecksByTeamId", () => {
		it("delegates to repository", async () => {
			const { service, checksRepository } = createService();

			const result = await service.deleteChecksByTeamId({ teamId: "team-1" });

			expect(checksRepository.deleteByTeamId).toHaveBeenCalledWith("team-1");
			expect(result).toBe(10);
		});

		it("deletes the team's rollups and still returns the check count", async () => {
			const { service, checkRollupsRepository } = createService();

			const result = await service.deleteChecksByTeamId({ teamId: "team-1" });

			expect(checkRollupsRepository.deleteByTeamId).toHaveBeenCalledWith("team-1");
			expect(result).toBe(10);
		});
	});

	describe("applyRetention", () => {
		it("sets the collection TTL in seconds from checkTTL days", async () => {
			const { service, checksRepository } = createService();

			await service.applyRetention(30, 30);

			expect(checksRepository.setExpireAfterSeconds).toHaveBeenCalledWith(30 * 24 * 60 * 60);
			expect(checksRepository.deleteOlderThan).not.toHaveBeenCalled();
		});

		it("turns the TTL off for the unlimited sentinel (366)", async () => {
			const { service, checksRepository } = createService();

			await service.applyRetention(366, 366);

			expect(checksRepository.setExpireAfterSeconds).toHaveBeenCalledWith(null);
		});

		it.each([
			{ label: "NaN", value: Number.NaN },
			{ label: "undefined", value: undefined },
			{ label: "zero", value: 0 },
			{ label: "a negative number", value: -1 },
			{ label: "a fraction", value: 1.5 },
		])("does not touch the collection when checkTTL is $label", async ({ value }) => {
			const { service, checksRepository, checkRollupsRepository, logger } = createService();

			await service.applyRetention(value as number, 365);

			expect(checksRepository.setExpireAfterSeconds).not.toHaveBeenCalled();
			expect(checksRepository.deleteOlderThan).not.toHaveBeenCalled();
			expect(checkRollupsRepository.deleteOlderThan).not.toHaveBeenCalled();
			expect(logger.error).toHaveBeenCalledTimes(1);
		});

		it("sets the same TTL on the geo checks collection", async () => {
			const { service, geoChecksRepository } = createService();

			await service.applyRetention(30, 365);

			expect(geoChecksRepository.setExpireAfterSeconds).toHaveBeenCalledWith(30 * 24 * 60 * 60);
			expect(geoChecksRepository.deleteOlderThan).not.toHaveBeenCalled();
		});

		it("turns the geo checks TTL off when check retention is unlimited", async () => {
			const { service, geoChecksRepository } = createService();

			await service.applyRetention(366, 366);

			expect(geoChecksRepository.setExpireAfterSeconds).toHaveBeenCalledWith(null);
		});

		it("deletes expired geo checks directly when the TTL is not permitted", async () => {
			jest.useFakeTimers({ now: new Date("2026-06-01T00:00:00.000Z") });
			const { service, geoChecksRepository, logger } = createService();
			geoChecksRepository.setExpireAfterSeconds.mockResolvedValue(false);

			await service.applyRetention(30, 30);

			expect(geoChecksRepository.deleteOlderThan).toHaveBeenCalledWith(new Date("2026-05-02T00:00:00.000Z"));
			expect(logger.error).not.toHaveBeenCalled();
			jest.useRealTimers();
		});

		it("still applies geo check and rollup retention when check retention fails", async () => {
			const { service, checksRepository, geoChecksRepository, checkRollupsRepository, logger } = createService();
			checksRepository.setExpireAfterSeconds.mockRejectedValue(new Error("connection closed"));

			await service.applyRetention(30, 30);

			expect(geoChecksRepository.setExpireAfterSeconds).toHaveBeenCalledWith(30 * 24 * 60 * 60);
			expect(checkRollupsRepository.deleteOlderThan).toHaveBeenCalled();
			expect(logger.error).toHaveBeenCalledWith(expect.anything(), expect.stringContaining("Check retention not applied"));
		});

		it("logs and still applies rollup retention when geo check retention fails", async () => {
			const { service, checksRepository, geoChecksRepository, checkRollupsRepository, logger } = createService();
			geoChecksRepository.setExpireAfterSeconds.mockRejectedValue(new Error("connection closed"));

			await expect(service.applyRetention(30, 30)).resolves.toBeUndefined();

			expect(checksRepository.setExpireAfterSeconds).toHaveBeenCalledWith(30 * 24 * 60 * 60);
			expect(checkRollupsRepository.deleteOlderThan).toHaveBeenCalled();
			expect(logger.error).toHaveBeenCalledWith(expect.anything(), expect.stringContaining("Geo check retention not applied"));
		});

		it("does not touch geo checks when checkTTL is invalid", async () => {
			const { service, geoChecksRepository } = createService();

			await service.applyRetention(0, 365);

			expect(geoChecksRepository.setExpireAfterSeconds).not.toHaveBeenCalled();
			expect(geoChecksRepository.deleteOlderThan).not.toHaveBeenCalled();
		});

		it("deletes expired checks directly when the TTL is not permitted", async () => {
			jest.useFakeTimers({ now: new Date("2026-06-01T00:00:00.000Z") });
			const { service, checksRepository, logger } = createService();
			checksRepository.setExpireAfterSeconds.mockResolvedValue(false);

			await service.applyRetention(30, 30);

			expect(checksRepository.deleteOlderThan).toHaveBeenCalledWith(new Date("2026-05-02T00:00:00.000Z"));
			expect(logger.error).not.toHaveBeenCalled();
			jest.useRealTimers();
		});

		it("does not delete anything when retention is unlimited and the TTL is not permitted", async () => {
			const { service, checksRepository } = createService();
			checksRepository.setExpireAfterSeconds.mockResolvedValue(false);

			await service.applyRetention(366, 366);

			expect(checksRepository.deleteOlderThan).not.toHaveBeenCalled();
		});

		it("logs and does not delete when setting the TTL fails for another reason", async () => {
			const { service, checksRepository, logger } = createService();
			checksRepository.setExpireAfterSeconds.mockRejectedValue(new Error("connection closed"));

			await expect(service.applyRetention(30, 30)).resolves.toBeUndefined();

			expect(checksRepository.deleteOlderThan).not.toHaveBeenCalled();
			expect(logger.error).toHaveBeenCalledTimes(1);
		});

		it("deletes rollup rows older than the retention period", async () => {
			jest.useFakeTimers({ now: new Date("2026-06-01T00:00:00.000Z") });
			const { service, checkRollupsRepository } = createService();

			await service.applyRetention(30, 30);

			expect(checkRollupsRepository.deleteOlderThan).toHaveBeenCalledWith(new Date("2026-05-02T00:00:00.000Z"));
			jest.useRealTimers();
		});

		it("deletes rollup rows at the summary retention when it is longer than check retention", async () => {
			jest.useFakeTimers({ now: new Date("2026-06-01T00:00:00.000Z") });
			const { service, checksRepository, checkRollupsRepository } = createService();

			await service.applyRetention(30, 365);

			expect(checksRepository.setExpireAfterSeconds).toHaveBeenCalledWith(30 * 24 * 60 * 60);
			expect(checkRollupsRepository.deleteOlderThan).toHaveBeenCalledWith(new Date("2025-06-01T00:00:00.000Z"));
			jest.useRealTimers();
		});

		it("keeps rollup rows for the check retention when the summary retention is shorter", async () => {
			jest.useFakeTimers({ now: new Date("2026-06-01T00:00:00.000Z") });
			const { service, checkRollupsRepository } = createService();

			await service.applyRetention(90, 30);

			expect(checkRollupsRepository.deleteOlderThan).toHaveBeenCalledWith(new Date("2026-03-03T00:00:00.000Z"));
			jest.useRealTimers();
		});

		it("keeps every rollup row when the summary retention is unlimited and checks still expire", async () => {
			const { service, checksRepository, checkRollupsRepository } = createService();

			await service.applyRetention(30, 366);

			expect(checksRepository.setExpireAfterSeconds).toHaveBeenCalledWith(30 * 24 * 60 * 60);
			expect(checkRollupsRepository.deleteOlderThan).not.toHaveBeenCalled();
		});

		it("keeps every rollup row when check retention is unlimited, whatever the summary retention", async () => {
			const { service, checkRollupsRepository } = createService();

			await service.applyRetention(366, 365);

			expect(checkRollupsRepository.deleteOlderThan).not.toHaveBeenCalled();
		});

		it.each([
			{ label: "zero", value: 0 },
			{ label: "a fraction", value: 30.5 },
			{ label: "not a number", value: Number.NaN },
			{ label: "missing", value: undefined },
		])("applies check retention and leaves rollup rows alone when rollupTTL is $label", async ({ value }) => {
			const { service, checksRepository, checkRollupsRepository, logger } = createService();

			await service.applyRetention(30, value as number);

			expect(checksRepository.setExpireAfterSeconds).toHaveBeenCalledWith(30 * 24 * 60 * 60);
			expect(checkRollupsRepository.deleteOlderThan).not.toHaveBeenCalled();
			expect(logger.error).toHaveBeenCalledWith({ rollupTTL: value }, expect.stringContaining("rollupTTL"));
		});

		it("keeps every rollup row when retention is unlimited", async () => {
			const { service, checkRollupsRepository } = createService();

			await service.applyRetention(366, 366);

			expect(checkRollupsRepository.deleteOlderThan).not.toHaveBeenCalled();
		});

		it("still deletes old rollup rows when the checks TTL could not be set", async () => {
			const { service, checksRepository, checkRollupsRepository } = createService();
			checksRepository.setExpireAfterSeconds.mockRejectedValue(new Error("connection closed"));

			await service.applyRetention(30, 30);

			expect(checkRollupsRepository.deleteOlderThan).toHaveBeenCalledTimes(1);
		});

		it("logs and does not throw when deleting old rollup rows fails", async () => {
			const { service, checkRollupsRepository, logger } = createService();
			checkRollupsRepository.deleteOlderThan.mockRejectedValue(new Error("connection closed"));

			await expect(service.applyRetention(30, 30)).resolves.toBeUndefined();

			expect(logger.error).toHaveBeenCalledTimes(1);
		});

		it("logs and does not throw when the fallback delete fails", async () => {
			const { service, checksRepository, logger } = createService();
			checksRepository.setExpireAfterSeconds.mockResolvedValue(false);
			checksRepository.deleteOlderThan.mockRejectedValue(new Error("not the metaField"));

			await expect(service.applyRetention(30, 30)).resolves.toBeUndefined();

			expect(logger.error).toHaveBeenCalledTimes(1);
		});
	});
});
