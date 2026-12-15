import type { ICheckRollupsRepository } from "@/domain/check-rollups/check-rollup.repository.interface.js";
import type { IMonitorsRepository } from "@/domain/monitors/monitor.repository.interface.js";
import type { IChecksRepository } from "@/domain/checks/check.repository.interface.js";
import type { ISettingsService } from "@/domain/app-settings/app-settings.service.js";
import { CHECK_TTL_SENTINEL } from "@/domain/checks/check.type.js";
import {
	ROLLUP_BUCKET_MS,
	ROLLUP_CHUNK_HOURS,
	ROLLUP_REROLL_HOURS,
	ROLLUP_RETENTION_MARGIN_HOURS,
	floorToRollupBucket,
	type HardwareMonitorInterval,
} from "@/domain/check-rollups/check-rollup.type.js";
import { MS_PER_HOUR, MS_PER_DAY } from "@/utils/time.js";

const SERVICE_NAME = "CheckRollupService";
const CHUNK_MS = ROLLUP_CHUNK_HOURS * MS_PER_HOUR;
const REROLL_MS = ROLLUP_REROLL_HOURS * MS_PER_HOUR; // Roll ups overlap by 2h to account for late checks
const RETENTION_MARGIN_MS = ROLLUP_RETENTION_MARGIN_HOURS * MS_PER_HOUR;

const ceilToBucket = (ms: number): number => Math.ceil(ms / ROLLUP_BUCKET_MS) * ROLLUP_BUCKET_MS;
export interface ICheckRollupService {
	rollUpClosedBuckets(): Promise<void>;
}

export class CheckRollupService implements ICheckRollupService {
	static SERVICE_NAME = SERVICE_NAME;

	constructor(
		private checkRollupsRepository: ICheckRollupsRepository,
		private checksRepository: IChecksRepository,
		private settingsService: ISettingsService,
		private monitorsRepository: IMonitorsRepository
	) {}

	private findUnclampedStart = async (now: number): Promise<number | null> => {
		const latest = await this.checkRollupsRepository.findLatestBucketStart();
		// If we already have rollups, start at the bucket that was open REROLL_MS ago or at the bucket after the latest if that is earlier.
		// This ensures we roll up old data again in case late checks arrive
		if (latest) return Math.min(latest.getTime() + ROLLUP_BUCKET_MS, floorToRollupBucket(now - REROLL_MS));

		// Otherwise, this is the first rollup find the oldest check and start from there
		// If there aren't any checks at all, return null, nothing to do
		const oldest = await this.checksRepository.findOldestCreatedAt();
		if (!oldest) return null;
		return floorToRollupBucket(oldest.getTime());
	};

	private findWindowStart = async (now: number): Promise<number | null> => {
		const start = await this.findUnclampedStart(now);
		if (start === null) return null;

		// A start date was returned.  If it's older than our check TTL value, we clamp there
		// margin is added to check TTL so we don't rollup checks meant to expire
		const { checkTTL } = await this.settingsService.getDBSettings();
		if (checkTTL === CHECK_TTL_SENTINEL) return start;
		const retentionFloor = ceilToBucket(now - checkTTL * MS_PER_DAY + RETENTION_MARGIN_MS);

		return Math.max(start, retentionFloor);
	};

	private findHardwareIntervals = async (): Promise<HardwareMonitorInterval[]> => {
		const monitors = await this.monitorsRepository.findAllForScheduling();
		return monitors.filter((monitor) => monitor.type === "hardware").map((monitor) => ({ monitorId: monitor.id, intervalMs: monitor.interval }));
	};

	rollUpClosedBuckets = async (): Promise<void> => {
		const now = Date.now();
		const to = floorToRollupBucket(now);
		const from = await this.findWindowStart(now);
		if (from === null || from >= to) return;

		const hardwareIntervals = await this.findHardwareIntervals();
		for (let chunkStart = from; chunkStart < to; chunkStart += CHUNK_MS) {
			const chunkEnd = Math.min(chunkStart + CHUNK_MS, to);
			await this.checkRollupsRepository.rollUp(new Date(chunkStart), new Date(chunkEnd), hardwareIntervals);
		}
	};
}
