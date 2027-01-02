import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { CheckRollupService } from "../../../src/domain/check-rollups/check-rollup.service.ts";

const NOW = new Date("2026-03-10T10:07:30.000Z");
const TODAY = "2026-03-10T00:00:00.000Z";
const YESTERDAY = "2026-03-09T00:00:00.000Z";

const setup = (
	options: { now?: Date; latest?: Date; oldest?: Date; checkTTL?: number; monitors?: { id: string; type: string; interval: number }[] } = {}
) => {
	jest.useFakeTimers();
	jest.setSystemTime(options.now ?? NOW);
	const checkRollupsRepository = {
		rollUp: jest.fn<any>().mockResolvedValue(undefined),
		findLatestBucketStart: jest.fn<any>().mockResolvedValue(options.latest ?? null),
	};
	const checksRepository = {
		findOldestCreatedAt: jest.fn<any>().mockResolvedValue(options.oldest ?? null),
	};
	const settingsService = {
		getDBSettings: jest.fn<any>().mockResolvedValue({ checkTTL: options.checkTTL ?? 30 }),
	};
	const monitorsRepository = {
		findAllForScheduling: jest.fn<any>().mockResolvedValue(options.monitors ?? []),
	};
	const service = new CheckRollupService(checkRollupsRepository as any, checksRepository as any, settingsService as any, monitorsRepository as any);
	const windows = () => checkRollupsRepository.rollUp.mock.calls.map(([from, to]: Date[]) => [from?.toISOString(), to?.toISOString()]);
	return { service, checkRollupsRepository, checksRepository, windows };
};

afterEach(() => {
	jest.useRealTimers();
});

describe("CheckRollupService.rollUpClosedBuckets", () => {
	it("does nothing when there are no rollups and no checks", async () => {
		const { service, checkRollupsRepository } = setup();

		await service.rollUpClosedBuckets();

		expect(checkRollupsRepository.rollUp).not.toHaveBeenCalled();
	});

	it("backfills from the oldest check's day, one day per call, up to the start of today", async () => {
		const { service, windows } = setup({ oldest: new Date("2026-03-08T09:20:00.000Z") });

		await service.rollUpClosedBuckets();

		expect(windows()).toEqual([
			["2026-03-08T00:00:00.000Z", YESTERDAY],
			[YESTERDAY, TODAY],
		]);
	});

	it("rolls up yesterday on the first run after midnight", async () => {
		const { service, checksRepository, windows } = setup({ now: new Date("2026-03-10T00:10:00.000Z"), latest: new Date("2026-03-08T00:00:00.000Z") });

		await service.rollUpClosedBuckets();

		expect(windows()).toEqual([[YESTERDAY, TODAY]]);
		expect(checksRepository.findOldestCreatedAt).not.toHaveBeenCalled();
	});

	it("rolls up yesterday again while the day is less than two hours old", async () => {
		const { service, windows } = setup({ now: new Date("2026-03-10T01:59:00.000Z"), latest: new Date(YESTERDAY) });

		await service.rollUpClosedBuckets();

		expect(windows()).toEqual([[YESTERDAY, TODAY]]);
	});

	it("does nothing once yesterday is rolled up and the day is two hours old", async () => {
		const { service, checkRollupsRepository } = setup({ now: new Date("2026-03-10T02:00:00.000Z"), latest: new Date(YESTERDAY) });

		await service.rollUpClosedBuckets();

		expect(checkRollupsRepository.rollUp).not.toHaveBeenCalled();
	});

	it("catches up one day per call from the day after the latest after downtime", async () => {
		const { service, windows } = setup({ latest: new Date("2026-03-06T00:00:00.000Z") });

		await service.rollUpClosedBuckets();

		expect(windows()).toEqual([
			["2026-03-07T00:00:00.000Z", "2026-03-08T00:00:00.000Z"],
			["2026-03-08T00:00:00.000Z", YESTERDAY],
			[YESTERDAY, TODAY],
		]);
	});

	it("does not roll up a day that retention has started to expire", async () => {
		const { service, windows } = setup({ oldest: new Date("2026-03-05T00:00:00.000Z"), checkTTL: 3 });

		await service.rollUpClosedBuckets();

		expect(windows()).toEqual([
			["2026-03-08T00:00:00.000Z", YESTERDAY],
			[YESTERDAY, TODAY],
		]);
	});

	it("rolls up nothing when checks are kept for one day", async () => {
		const { service, checkRollupsRepository } = setup({ oldest: new Date("2026-03-05T00:00:00.000Z"), checkTTL: 1 });

		await service.rollUpClosedBuckets();

		expect(checkRollupsRepository.rollUp).not.toHaveBeenCalled();
	});

	it("applies no retention boundary when retention is unlimited", async () => {
		const { service, windows } = setup({ oldest: new Date("2025-01-01T00:00:00.000Z"), checkTTL: 366 });

		await service.rollUpClosedBuckets();

		expect(windows()[0]?.[0]).toBe("2025-01-01T00:00:00.000Z");
	});

	it("does nothing when the only checks are from today", async () => {
		const { service, checkRollupsRepository } = setup({ oldest: new Date("2026-03-10T10:03:00.000Z") });

		await service.rollUpClosedBuckets();

		expect(checkRollupsRepository.rollUp).not.toHaveBeenCalled();
	});

	it("passes the interval of every hardware monitor to each chunk", async () => {
		const { service, checkRollupsRepository } = setup({
			oldest: new Date("2026-03-08T09:20:00.000Z"),
			monitors: [
				{ id: "hardware-1", type: "hardware", interval: 60000 },
				{ id: "http-1", type: "http", interval: 30000 },
				{ id: "hardware-2", type: "hardware", interval: 300000 },
			],
		});

		await service.rollUpClosedBuckets();

		const intervals = checkRollupsRepository.rollUp.mock.calls.map((call: unknown[]) => call[2]);
		expect(intervals.length).toBeGreaterThan(1);
		for (const passed of intervals) {
			expect(passed).toEqual([
				{ monitorId: "hardware-1", intervalMs: 60000 },
				{ monitorId: "hardware-2", intervalMs: 300000 },
			]);
		}
	});
});
