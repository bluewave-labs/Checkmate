import { describe, expect, it } from "@jest/globals";
import { createHeartbeatTestHarness, makeMonitor } from "../helpers/heartbeatTestHarness.ts";
import type { Monitor } from "../../src/domain/monitors/monitor.type.ts";
import type { MaintenanceWindow } from "../../src/domain/maintenance-windows/maintenance-window.type.ts";
import type { HardwareStatusPayload, MonitorStatusResponse } from "../../src/types/network.ts";

const HOUR_MS = 60 * 60 * 1000;
const WINDOW_SIZE = 5;
const MONITOR_ID = "mon-1";
const TEAM_ID = "team-1";
const BREACHING_CPU = 0.9;
const NORMAL_CPU = 0.1;

const makeMaintenanceWindow = (): MaintenanceWindow => ({
	id: "mw-1",
	monitorIds: [MONITOR_ID],
	teamId: TEAM_ID,
	active: true,
	name: "Test Maintenance",
	duration: 2,
	durationUnit: "hours",
	repeat: 0,
	start: new Date(Date.now() - HOUR_MS).toISOString(),
	end: new Date(Date.now() + HOUR_MS).toISOString(),
	createdAt: new Date().toISOString(),
	updatedAt: new Date().toISOString(),
});

const makeHardwareMonitor = (): Monitor =>
	makeMonitor({
		type: "hardware",
		cpuAlertThreshold: 80,
		cpuAlertCounter: 5,
		memoryAlertThreshold: 100,
		memoryAlertCounter: 5,
		diskAlertThreshold: 100,
		diskAlertCounter: 5,
		tempAlertThreshold: 100,
		tempAlertCounter: 5,
		selectedDisks: [],
	});

const makeHardwareResponse = (cpuUsage: number, reachable: boolean): MonitorStatusResponse<HardwareStatusPayload> => ({
	monitorId: MONITOR_ID,
	teamId: TEAM_ID,
	type: "hardware",
	status: reachable,
	code: reachable ? 200 : 503,
	message: reachable ? "OK" : "Unavailable",
	responseTime: 50,
	payload: {
		data: {
			cpu: { usage_percent: cpuUsage, temperature: [] },
			memory: { usage_percent: 0.3 },
			disk: [{ usage_percent: 0.2 }],
		},
	},
});

const setup = async (monitor: Monitor = makeMonitor()) => {
	const h = createHeartbeatTestHarness();
	h.monitorsRepo.seed(monitor);

	const storedMonitor = () => h.monitorsRepo.findById(MONITOR_ID, TEAM_ID);
	const settleNotifications = () => new Promise((resolve) => setImmediate(resolve));

	const runChecks = async (up: boolean, count: number) => {
		for (let i = 0; i < count; i++) {
			h.setNextResponse(up, up ? 200 : 503);
			await h.heartbeatJob(monitor);
		}
		await settleNotifications();
	};

	const runHardwareChecks = async (cpuUsage: number, count: number, reachable = true) => {
		for (let i = 0; i < count; i++) {
			h.setNextResponseFull(makeHardwareResponse(cpuUsage, reachable));
			await h.heartbeatJob(monitor);
		}
		await settleNotifications();
	};

	const sentTransitions = () => h.notificationsService.handleNotifications.mock.calls.map((call) => call[2].transition).filter(Boolean);
	const openIncidents = () => h.incidentsRepo.getAll().filter((incident) => incident.status === true);

	const passThroughMaintenance = async () => {
		h.maintenanceWindowsRepo.findByMonitorId.mockResolvedValue([makeMaintenanceWindow()]);
		await h.heartbeatJob(monitor);
		expect((await storedMonitor()).status).toBe("maintenance");
		h.maintenanceWindowsRepo.findByMonitorId.mockResolvedValue([]);
	};

	const pauseAndResume = async () => {
		await h.monitorsRepo.updateById(MONITOR_ID, TEAM_ID, { status: "paused" });
		await h.monitorsRepo.updateById(MONITOR_ID, TEAM_ID, { status: "initializing" });
	};

	const startWindowThroughApiAndEndIt = async () => {
		await h.monitorsRepo.updateById(MONITOR_ID, TEAM_ID, { status: "maintenance" });
		await h.monitorsRepo.updateById(MONITOR_ID, TEAM_ID, { status: "initializing" });
	};

	const resolveOpenIncidentsByHand = async () => {
		for (const incident of openIncidents()) {
			await h.incidentsRepo.updateById(incident.id, incident.teamId, { ...incident, status: false, resolutionType: "manual" });
		}
	};

	return {
		h,
		storedMonitor,
		runChecks,
		runHardwareChecks,
		sentTransitions,
		openIncidents,
		passThroughMaintenance,
		pauseAndResume,
		startWindowThroughApiAndEndIt,
		resolveOpenIncidentsByHand,
	};
};

const setupDown = async () => {
	const ctx = await setup();
	await ctx.runChecks(false, WINDOW_SIZE);
	expect((await ctx.storedMonitor()).status).toBe("down");
	expect(ctx.sentTransitions()).toEqual(["status_down"]);
	expect(ctx.openIncidents()).toHaveLength(1);
	return ctx;
};

const setupBreached = async () => {
	const ctx = await setup(makeHardwareMonitor());
	await ctx.runHardwareChecks(BREACHING_CPU, WINDOW_SIZE);
	expect((await ctx.storedMonitor()).status).toBe("breached");
	expect(ctx.sentTransitions()).toEqual(["threshold_breach"]);
	expect(ctx.openIncidents()).toHaveLength(1);
	return ctx;
};

describe("Heartbeat job: the first checks after a hold", () => {
	describe("after a maintenance window", () => {
		it("does not send 'down' again when the outage began before the window", async () => {
			const ctx = await setupDown();
			await ctx.passThroughMaintenance();

			await ctx.runChecks(false, WINDOW_SIZE + 2);

			expect((await ctx.storedMonitor()).status).toBe("down");
			expect(ctx.sentTransitions()).toEqual(["status_down"]);
			expect(ctx.h.incidentsRepo.getAll()).toHaveLength(1);
			expect(ctx.openIncidents()).toHaveLength(1);
		});

		it("sends the recovery on the first check and closes the incident when the monitor came back during the window", async () => {
			const ctx = await setupDown();
			await ctx.passThroughMaintenance();

			await ctx.runChecks(true, 1);

			expect((await ctx.storedMonitor()).status).toBe("up");
			expect(ctx.sentTransitions()).toEqual(["status_down", "status_up"]);
			expect(ctx.openIncidents()).toHaveLength(0);
			expect(ctx.h.incidentsRepo.getAll()[0].resolutionType).toBe("automatic");
		});

		it("sends the recovery only once", async () => {
			const ctx = await setupDown();
			await ctx.passThroughMaintenance();

			await ctx.runChecks(true, WINDOW_SIZE + 2);

			expect(ctx.sentTransitions()).toEqual(["status_down", "status_up"]);
		});

		it("notifies and opens a second incident when a monitor that recovered in the window goes down again", async () => {
			const ctx = await setupDown();
			await ctx.passThroughMaintenance();
			await ctx.runChecks(true, WINDOW_SIZE + 1);

			await ctx.runChecks(false, WINDOW_SIZE + 1);

			expect((await ctx.storedMonitor()).status).toBe("down");
			expect(ctx.sentTransitions()).toEqual(["status_down", "status_up", "status_down"]);
			expect(ctx.h.incidentsRepo.getAll()).toHaveLength(2);
			expect(ctx.openIncidents()).toHaveLength(1);
		});

		it("sends 'down' once when a monitor that was up goes down during the window", async () => {
			const ctx = await setup();
			await ctx.passThroughMaintenance();

			await ctx.runChecks(false, WINDOW_SIZE + 1);

			expect((await ctx.storedMonitor()).status).toBe("down");
			expect(ctx.sentTransitions()).toEqual(["status_down"]);
			expect(ctx.openIncidents()).toHaveLength(1);
		});

		it("sends nothing when the monitor was up before the window and is up after it", async () => {
			const ctx = await setup();
			await ctx.passThroughMaintenance();

			await ctx.runChecks(true, WINDOW_SIZE + 1);

			expect((await ctx.storedMonitor()).status).toBe("up");
			expect(ctx.sentTransitions()).toEqual([]);
			expect(ctx.h.incidentsRepo.getAll()).toHaveLength(0);
		});

		it("opens a new incident and notifies when the incident was resolved by hand during the window", async () => {
			const ctx = await setupDown();
			await ctx.passThroughMaintenance();
			await ctx.resolveOpenIncidentsByHand();

			await ctx.runChecks(false, 1);

			expect(ctx.sentTransitions()).toEqual(["status_down", "status_down"]);
			expect(ctx.h.incidentsRepo.getAll()).toHaveLength(2);
			expect(ctx.openIncidents()).toHaveLength(1);
		});

		it("still sends 'down' when the incident lookup fails", async () => {
			const ctx = await setupDown();
			await ctx.passThroughMaintenance();
			const findActive = ctx.h.incidentsRepo.findActiveByMonitorId.bind(ctx.h.incidentsRepo);
			let failed = false;
			ctx.h.incidentsRepo.findActiveByMonitorId = async (monitorId, teamId) => {
				if (failed) return findActive(monitorId, teamId);
				failed = true;
				throw new Error("db down");
			};

			await ctx.runChecks(false, 1);

			expect((await ctx.storedMonitor()).status).toBe("down");
			expect(ctx.sentTransitions()).toEqual(["status_down", "status_down"]);
			expect(ctx.h.incidentsRepo.getAll()).toHaveLength(1);
		});
	});

	describe("after a window started through the API, which keeps the check window", () => {
		it("does not send 'down' again when the outage continues", async () => {
			const ctx = await setupDown();
			await ctx.startWindowThroughApiAndEndIt();

			await ctx.runChecks(false, 3);

			expect((await ctx.storedMonitor()).status).toBe("down");
			expect(ctx.sentTransitions()).toEqual(["status_down"]);
			expect(ctx.openIncidents()).toHaveLength(1);
		});

		it("sends the recovery once the check window agrees the monitor is up", async () => {
			const ctx = await setupDown();
			await ctx.startWindowThroughApiAndEndIt();

			await ctx.runChecks(true, WINDOW_SIZE + 1);

			expect((await ctx.storedMonitor()).status).toBe("up");
			expect(ctx.sentTransitions()).toEqual(["status_down", "status_up"]);
			expect(ctx.openIncidents()).toHaveLength(0);
		});
	});

	describe("after a pause", () => {
		it("does not send 'down' again when the monitor is resumed and still down", async () => {
			const ctx = await setupDown();
			await ctx.pauseAndResume();

			await ctx.runChecks(false, 3);

			expect((await ctx.storedMonitor()).status).toBe("down");
			expect(ctx.sentTransitions()).toEqual(["status_down"]);
			expect(ctx.h.incidentsRepo.getAll()).toHaveLength(1);
		});

		it("does not send 'down' again when the first check passes but the check window still says down", async () => {
			const ctx = await setupDown();
			await ctx.pauseAndResume();

			await ctx.runChecks(true, 1);

			expect((await ctx.storedMonitor()).status).toBe("down");
			expect(ctx.sentTransitions()).toEqual(["status_down"]);
			expect(ctx.openIncidents()).toHaveLength(1);
		});

		it("sends the recovery and closes the incident when the monitor is resumed and up", async () => {
			const ctx = await setupDown();
			await ctx.pauseAndResume();

			await ctx.runChecks(true, WINDOW_SIZE + 1);

			expect((await ctx.storedMonitor()).status).toBe("up");
			expect(ctx.sentTransitions()).toEqual(["status_down", "status_up"]);
			expect(ctx.openIncidents()).toHaveLength(0);
		});
	});

	describe("a new monitor", () => {
		it("sends 'down' when its first check fails", async () => {
			const ctx = await setup(makeMonitor({ status: "initializing", statusWindow: [] }));

			await ctx.runChecks(false, 1);

			expect((await ctx.storedMonitor()).status).toBe("down");
			expect(ctx.sentTransitions()).toEqual(["status_down"]);
			expect(ctx.openIncidents()).toHaveLength(1);
		});

		it("sends nothing when its first check passes", async () => {
			const ctx = await setup(makeMonitor({ status: "initializing", statusWindow: [] }));

			await ctx.runChecks(true, 1);

			expect((await ctx.storedMonitor()).status).toBe("up");
			expect(ctx.sentTransitions()).toEqual([]);
			expect(ctx.h.incidentsRepo.getAll()).toHaveLength(0);
		});
	});

	describe("a breached hardware monitor after a maintenance window", () => {
		it("does not send the breach again while it is still breaching", async () => {
			const ctx = await setupBreached();
			await ctx.passThroughMaintenance();

			await ctx.runHardwareChecks(BREACHING_CPU, WINDOW_SIZE + 2);

			expect((await ctx.storedMonitor()).status).toBe("breached");
			expect(ctx.sentTransitions()).toEqual(["threshold_breach"]);
			expect(ctx.h.incidentsRepo.getAll()).toHaveLength(1);
			expect(ctx.openIncidents()).toHaveLength(1);
		});

		it("stays 'breached' on the first normal check, then resolves once the check window is full", async () => {
			const ctx = await setupBreached();
			await ctx.passThroughMaintenance();

			await ctx.runHardwareChecks(NORMAL_CPU, 1);
			expect((await ctx.storedMonitor()).status).toBe("breached");
			expect(ctx.sentTransitions()).toEqual(["threshold_breach"]);

			await ctx.runHardwareChecks(NORMAL_CPU, WINDOW_SIZE);
			expect((await ctx.storedMonitor()).status).toBe("up");
			expect(ctx.sentTransitions()).toEqual(["threshold_breach", "threshold_resolved"]);
			expect(ctx.openIncidents()).toHaveLength(0);
		});

		it("sends 'down' when the host is unreachable after the window", async () => {
			const ctx = await setupBreached();
			await ctx.passThroughMaintenance();

			await ctx.runHardwareChecks(NORMAL_CPU, 1, false);

			expect((await ctx.storedMonitor()).status).toBe("down");
			expect(ctx.sentTransitions()).toEqual(["threshold_breach", "status_down"]);
		});
	});
});
