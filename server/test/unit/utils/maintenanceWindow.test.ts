import { describe, expect, it } from "@jest/globals";
import { getCurrentOrNextOccurrence, isWindowActive } from "../../../src/utils/maintenanceWindow.ts";
import type { MaintenanceWindow } from "../../../src/domain/maintenance-windows/maintenance-window.type.ts";

const makeWindow = (overrides?: Partial<MaintenanceWindow>): MaintenanceWindow => {
	const now = Date.now();
	return {
		id: "mw-1",
		monitorIds: ["mon-1"],
		teamId: "team-1",
		active: true,
		name: "Scheduled Maintenance",
		duration: 60,
		durationUnit: "minutes",
		repeat: 0,
		start: new Date(now - 1000).toISOString(),
		end: new Date(now + 1000).toISOString(),
		createdAt: "2026-01-01T00:00:00Z",
		updatedAt: "2026-01-01T00:00:00Z",
		...overrides,
	};
};

describe("isWindowActive", () => {
	it("returns false when window.active is false even if dates span now", () => {
		expect(isWindowActive(makeWindow({ active: false }))).toBe(false);
	});

	it("returns true for a one-time window where now is between start and end", () => {
		expect(isWindowActive(makeWindow())).toBe(true);
	});

	it("returns false when the one-time window has not started yet", () => {
		const now = Date.now();
		expect(
			isWindowActive(
				makeWindow({
					start: new Date(now + 60_000).toISOString(),
					end: new Date(now + 120_000).toISOString(),
				})
			)
		).toBe(false);
	});

	it("returns false when the one-time window has already ended", () => {
		const now = Date.now();
		expect(
			isWindowActive(
				makeWindow({
					start: new Date(now - 120_000).toISOString(),
					end: new Date(now - 60_000).toISOString(),
					repeat: 0,
				})
			)
		).toBe(false);
	});

	it("returns true when a recurring window's advanced occurrence covers now", () => {
		const now = Date.now();
		// 2h ago, 10-min window, hourly repeat — third occurrence (0h) covers now
		expect(
			isWindowActive(
				makeWindow({
					start: new Date(now - 7_200_000).toISOString(),
					end: new Date(now - 7_200_000 + 600_000).toISOString(),
					repeat: 3_600_000,
				})
			)
		).toBe(true);
	});

	it("returns false when a recurring window's occurrences all miss now", () => {
		const now = Date.now();
		// 31min ago, 1-min window, hourly repeat → next occurrence ~29min from now
		expect(
			isWindowActive(
				makeWindow({
					start: new Date(now - 1_860_000).toISOString(),
					end: new Date(now - 1_800_000).toISOString(),
					repeat: 3_600_000,
				})
			)
		).toBe(false);
	});

	it("answers at once for a tiny repeat on an old window", () => {
		const win = makeWindow({ start: "1970-01-01T00:00:00Z", end: "1970-01-01T00:00:01Z", repeat: 1e-6 });

		expect(isWindowActive(win, new Date("2026-01-15T12:00:00Z"))).toBe(true);
	});

	it("treats a negative repeat as a window that does not repeat", () => {
		const win = makeWindow({ start: "2026-01-15T11:00:00Z", end: "2026-01-15T13:00:00Z", repeat: -3_600_000 });

		expect(isWindowActive(win, new Date("2026-01-15T12:00:00Z"))).toBe(true);
		expect(isWindowActive(win, new Date("2026-01-16T12:00:00Z"))).toBe(false);
	});

	it.each([
		["at the start of a later occurrence", "2026-03-15T11:00:00Z", true],
		["at the end of a later occurrence", "2026-03-15T13:00:00Z", true],
		["just after a later occurrence", "2026-03-15T13:00:01Z", false],
		["just before a later occurrence", "2026-03-15T10:59:59Z", false],
		["before the first occurrence", "2026-01-14T12:00:00Z", false],
	])("evaluates a daily window %s", (_label, now, expected) => {
		const win = makeWindow({ start: "2026-01-15T11:00:00Z", end: "2026-01-15T13:00:00Z", repeat: 86_400_000 });

		expect(isWindowActive(win, new Date(now))).toBe(expected);
	});

	it("respects the explicit `now` parameter for comparisons", () => {
		const win = makeWindow({
			start: "2026-01-15T11:00:00Z",
			end: "2026-01-15T13:00:00Z",
		});
		expect(isWindowActive(win, new Date("2026-01-15T12:00:00Z"))).toBe(true);
		expect(isWindowActive(win, new Date("2026-01-15T14:00:00Z"))).toBe(false);
		expect(isWindowActive(win, new Date("2026-01-15T10:00:00Z"))).toBe(false);
	});
});

describe("getCurrentOrNextOccurrence", () => {
	const now = new Date("2026-06-01T12:00:00.000Z");
	const DAILY = 86_400_000;
	const HOUR = 3_600_000;

	it.each([
		["inactive window", { active: false }],
		["invalid start date", { start: "invalid" }],
		["invalid end date", { end: "invalid" }],
		["end before start", { start: "2026-06-01T13:00:00.000Z", end: "2026-06-01T12:00:00.000Z" }],
		["equal start and end", { start: "2026-06-01T12:00:00.000Z", end: "2026-06-01T12:00:00.000Z" }],
		["expired one-time window", { start: "2026-06-01T09:00:00.000Z", end: "2026-06-01T10:00:00.000Z", repeat: 0 }],
		["expired negative repeat window", { start: "2026-06-01T09:00:00.000Z", end: "2026-06-01T10:00:00.000Z", repeat: -DAILY }],
	])("returns null for %s", (_label, overrides) => {
		expect(getCurrentOrNextOccurrence(makeWindow(overrides), now)).toBeNull();
	});

	it.each([
		[
			"active one-time window",
			{ start: "2026-06-01T11:30:00.000Z", end: "2026-06-01T12:30:00.000Z", repeat: 0 },
			{ start: "2026-06-01T11:30:00.000Z", end: "2026-06-01T12:30:00.000Z", isActive: true },
		],
		[
			"upcoming one-time window",
			{ start: "2026-06-01T14:00:00.000Z", end: "2026-06-01T15:00:00.000Z", repeat: 0 },
			{ start: "2026-06-01T14:00:00.000Z", end: "2026-06-01T15:00:00.000Z", isActive: false },
		],
		[
			"active recurring occurrence",
			{ start: "2026-05-30T11:30:00.000Z", end: "2026-05-30T12:30:00.000Z", repeat: DAILY },
			{ start: "2026-06-01T11:30:00.000Z", end: "2026-06-01T12:30:00.000Z", isActive: true },
		],
		[
			"upcoming recurring occurrence",
			{ start: "2026-05-30T14:00:00.000Z", end: "2026-05-30T15:00:00.000Z", repeat: DAILY },
			{ start: "2026-06-01T14:00:00.000Z", end: "2026-06-01T15:00:00.000Z", isActive: false },
		],
		[
			"duration greater than repeat",
			{
				start: new Date(now.getTime() - 5 * HOUR).toISOString(),
				end: new Date(now.getTime() - 3 * HOUR).toISOString(),
				repeat: HOUR,
			},
			{ start: "2026-06-01T12:00:00.000Z", end: "2026-06-01T14:00:00.000Z", isActive: true },
		],
		[
			"NaN repeat treated as non-repeating",
			{ start: "2026-06-01T11:30:00.000Z", end: "2026-06-01T12:30:00.000Z", repeat: Number.NaN },
			{ start: "2026-06-01T11:30:00.000Z", end: "2026-06-01T12:30:00.000Z", isActive: true },
		],
		[
			"Infinity repeat treated as non-repeating",
			{ start: "2026-06-01T11:30:00.000Z", end: "2026-06-01T12:30:00.000Z", repeat: Infinity },
			{ start: "2026-06-01T11:30:00.000Z", end: "2026-06-01T12:30:00.000Z", isActive: true },
		],
	])("resolves %s", (_label, overrides, expected) => {
		expect(getCurrentOrNextOccurrence(makeWindow(overrides), now)).toEqual(expected);
	});
});
