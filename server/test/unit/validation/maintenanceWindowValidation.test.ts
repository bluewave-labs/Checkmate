import { describe, expect, it, jest, afterEach } from "@jest/globals";
import {
	createMaintenanceWindowBodyValidation,
	editMaintenanceByIdWindowBodyValidation,
} from "../../../src/api/validation/maintenanceWindowValidation.ts";

const FROZEN_NOW = new Date("2026-05-07T12:00:00Z").getTime();

const baseCreateBody = (overrides: Record<string, unknown> = {}) => ({
	monitors: ["mon-1"],
	name: "Scheduled Maintenance",
	duration: 60,
	durationUnit: "minutes",
	start: new Date(FROZEN_NOW + 60 * 60 * 1000).toISOString(),
	end: new Date(FROZEN_NOW + 2 * 60 * 60 * 1000).toISOString(),
	repeat: 0,
	...overrides,
});

afterEach(() => {
	jest.useRealTimers();
});

describe("createMaintenanceWindowBodyValidation", () => {
	it("accepts a valid one-time window with end in the future", () => {
		jest.useFakeTimers().setSystemTime(FROZEN_NOW);
		const result = createMaintenanceWindowBodyValidation.safeParse(baseCreateBody());
		expect(result.success).toBe(true);
	});

	it("accepts a recurring window even when end is in the past", () => {
		jest.useFakeTimers().setSystemTime(FROZEN_NOW);
		const result = createMaintenanceWindowBodyValidation.safeParse(
			baseCreateBody({
				repeat: 1,
				start: new Date(FROZEN_NOW - 2 * 60 * 60 * 1000).toISOString(),
				end: new Date(FROZEN_NOW - 60 * 60 * 1000).toISOString(),
			})
		);
		expect(result.success).toBe(true);
	});

	it("rejects when end is before start", () => {
		jest.useFakeTimers().setSystemTime(FROZEN_NOW);
		const result = createMaintenanceWindowBodyValidation.safeParse(
			baseCreateBody({
				start: new Date(FROZEN_NOW + 2 * 60 * 60 * 1000).toISOString(),
				end: new Date(FROZEN_NOW + 60 * 60 * 1000).toISOString(),
			})
		);
		expect(result.success).toBe(false);
		if (!result.success) {
			expect(result.error.issues).toEqual(expect.arrayContaining([expect.objectContaining({ message: "End must be after start", path: ["end"] })]));
		}
	});

	it("rejects when end equals start", () => {
		jest.useFakeTimers().setSystemTime(FROZEN_NOW);
		const sameInstant = new Date(FROZEN_NOW + 60 * 60 * 1000).toISOString();
		const result = createMaintenanceWindowBodyValidation.safeParse(baseCreateBody({ start: sameInstant, end: sameInstant }));
		expect(result.success).toBe(false);
		if (!result.success) {
			expect(result.error.issues).toEqual(expect.arrayContaining([expect.objectContaining({ message: "End must be after start", path: ["end"] })]));
		}
	});

	it("rejects a one-time window with end in the past", () => {
		jest.useFakeTimers().setSystemTime(FROZEN_NOW);
		const result = createMaintenanceWindowBodyValidation.safeParse(
			baseCreateBody({
				start: new Date(FROZEN_NOW - 2 * 60 * 60 * 1000).toISOString(),
				end: new Date(FROZEN_NOW - 60 * 60 * 1000).toISOString(),
			})
		);
		expect(result.success).toBe(false);
		if (!result.success) {
			expect(result.error.issues).toEqual(
				expect.arrayContaining([
					expect.objectContaining({
						message: "End must be in the future for one-time maintenance windows",
						path: ["end"],
					}),
				])
			);
		}
	});

	it("rejects a one-time window with end exactly equal to now", () => {
		jest.useFakeTimers().setSystemTime(FROZEN_NOW);
		const result = createMaintenanceWindowBodyValidation.safeParse(
			baseCreateBody({
				start: new Date(FROZEN_NOW - 60 * 60 * 1000).toISOString(),
				end: new Date(FROZEN_NOW).toISOString(),
			})
		);
		expect(result.success).toBe(false);
		if (!result.success) {
			expect(result.error.issues).toEqual(
				expect.arrayContaining([
					expect.objectContaining({
						message: "End must be in the future for one-time maintenance windows",
						path: ["end"],
					}),
				])
			);
		}
	});

	it("rejects unknown fields under .strict()", () => {
		jest.useFakeTimers().setSystemTime(FROZEN_NOW);
		const result = createMaintenanceWindowBodyValidation.safeParse(baseCreateBody({ teamId: "team-1" }));
		expect(result.success).toBe(false);
	});

	it("rejects an invalid durationUnit value", () => {
		jest.useFakeTimers().setSystemTime(FROZEN_NOW);
		const result = createMaintenanceWindowBodyValidation.safeParse(baseCreateBody({ durationUnit: "weeks" }));
		expect(result.success).toBe(false);
	});

	it("rejects a missing required field", () => {
		jest.useFakeTimers().setSystemTime(FROZEN_NOW);
		const { name: _name, ...withoutName } = baseCreateBody();
		const result = createMaintenanceWindowBodyValidation.safeParse(withoutName);
		expect(result.success).toBe(false);
	});

	it("accepts an optional description string", () => {
		jest.useFakeTimers().setSystemTime(FROZEN_NOW);
		const result = createMaintenanceWindowBodyValidation.safeParse(baseCreateBody({ description: "Planned database upgrade" }));
		expect(result.success).toBe(true);
		if (result.success) {
			expect(result.data.description).toBe("Planned database upgrade");
		}
	});

	it("accepts a description at the 500-character limit and rejects 501", () => {
		jest.useFakeTimers().setSystemTime(FROZEN_NOW);
		expect(createMaintenanceWindowBodyValidation.safeParse(baseCreateBody({ description: "a".repeat(500) })).success).toBe(true);
		expect(createMaintenanceWindowBodyValidation.safeParse(baseCreateBody({ description: "a".repeat(501) })).success).toBe(false);
	});
});

describe("editMaintenanceByIdWindowBodyValidation", () => {

	it("validates optional description on edit", () => {
			const valid = editMaintenanceByIdWindowBodyValidation.safeParse({
					description: "Updated maintenance details",
			});

			expect(valid.success).toBe(true);
			if (valid.success) {
					expect(valid.data.description).toBe("Updated maintenance details");
			}

			expect(editMaintenanceByIdWindowBodyValidation.safeParse({ description: true }).success).toBe(false);
			expect(editMaintenanceByIdWindowBodyValidation.safeParse({ description: "a".repeat(500) }).success).toBe(true);
			expect(editMaintenanceByIdWindowBodyValidation.safeParse({ description: "a".repeat(501) }).success).toBe(false);
	});

	it("accepts an empty body (all fields optional)", () => {
		const result = editMaintenanceByIdWindowBodyValidation.safeParse({});
		expect(result.success).toBe(true);
	});

	it("accepts a partial update with only active toggled", () => {
		const result = editMaintenanceByIdWindowBodyValidation.safeParse({ active: false });
		expect(result.success).toBe(true);
	});

	it("rejects unknown fields under .strict()", () => {
		const result = editMaintenanceByIdWindowBodyValidation.safeParse({
			active: false,
			id: "mw-1",
		});
		expect(result.success).toBe(false);
	});

	it("rejects when start and end are both present and end <= start", () => {
		const start = new Date("2026-05-08T10:00:00Z").toISOString();
		const end = new Date("2026-05-08T09:00:00Z").toISOString();
		const result = editMaintenanceByIdWindowBodyValidation.safeParse({ start, end });
		expect(result.success).toBe(false);
		if (!result.success) {
			expect(result.error.issues).toEqual(expect.arrayContaining([expect.objectContaining({ message: "End must be after start", path: ["end"] })]));
		}
	});

	it("rejects a negative repeat", () => {
		expect(editMaintenanceByIdWindowBodyValidation.safeParse({ repeat: -1 }).success).toBe(false);
		expect(editMaintenanceByIdWindowBodyValidation.safeParse({ repeat: 0 }).success).toBe(true);
	});

	it("does not apply the start/end ordering rule when only end is provided", () => {
		const result = editMaintenanceByIdWindowBodyValidation.safeParse({
			end: new Date("2020-01-01T00:00:00Z").toISOString(),
		});
		expect(result.success).toBe(true);
	});

	it("does not apply the start/end ordering rule when only start is provided", () => {
		const result = editMaintenanceByIdWindowBodyValidation.safeParse({
			start: new Date("2099-01-01T00:00:00Z").toISOString(),
		});
		expect(result.success).toBe(true);
	});

	it("accepts a body without a monitors field (monitors is optional on edit)", () => {
		const result = editMaintenanceByIdWindowBodyValidation.safeParse({ name: "Updated Name" });
		expect(result.success).toBe(true);
	});

	it("accepts a body with one or more monitors", () => {
		const result = editMaintenanceByIdWindowBodyValidation.safeParse({ monitors: ["mon-1"] });
		expect(result.success).toBe(true);
	});

	it("rejects an empty monitors array", () => {
		const result = editMaintenanceByIdWindowBodyValidation.safeParse({ monitors: [] });
		expect(result.success).toBe(false);
		if (!result.success) {
			expect(result.error.issues).toEqual(
				expect.arrayContaining([expect.objectContaining({ message: "At least one monitor is required", path: ["monitors"] })])
			);
		}
	});
});

describe("maintenance window dates", () => {
	it("returns start and end as ISO strings", () => {
		jest.useFakeTimers().setSystemTime(FROZEN_NOW);

		const parsed = createMaintenanceWindowBodyValidation.parse(baseCreateBody({ start: "2026-05-07T13:00:00+02:00", end: "2026-05-07T15:00:00Z" }));

		expect(parsed.start).toBe("2026-05-07T11:00:00.000Z");
		expect(parsed.end).toBe("2026-05-07T15:00:00.000Z");
	});

	it("returns an expiry as an ISO string", () => {
		jest.useFakeTimers().setSystemTime(FROZEN_NOW);

		const parsed = createMaintenanceWindowBodyValidation.parse(baseCreateBody({ expiry: "2026-06-01T00:00:00Z" }));

		expect(parsed.expiry).toBe("2026-06-01T00:00:00.000Z");
	});

	it.each([
		["a number of milliseconds", FROZEN_NOW + 60 * 60 * 1000],
		["null", null],
		["a boolean", true],
		["text that is not a date", "tomorrow morning"],
	])("rejects %s as a start on create", (_label, start) => {
		jest.useFakeTimers().setSystemTime(FROZEN_NOW);

		expect(createMaintenanceWindowBodyValidation.safeParse(baseCreateBody({ start })).success).toBe(false);
	});

	it.each([
		["a number of milliseconds", FROZEN_NOW],
		["null", null],
		["text that is not a date", "next week"],
	])("rejects %s as an end on edit", (_label, end) => {
		expect(editMaintenanceByIdWindowBodyValidation.safeParse({ end }).success).toBe(false);
	});

	it("returns an edited start as an ISO string", () => {
		const parsed = editMaintenanceByIdWindowBodyValidation.parse({ start: "2026-05-08T09:30:00Z" });

		expect(parsed.start).toBe("2026-05-08T09:30:00.000Z");
	});
});
