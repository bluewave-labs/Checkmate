import type { z } from "zod";
import type {
	checkRollupChangeSecondsSchema,
	checkRollupHardwareDiskSchema,
	checkRollupHardwareInterfaceSchema,
	checkRollupHardwareRaidSchema,
	checkRollupHardwareSchema,
	checkRollupSchema,
	checkRollupSumCountSchema,
	checkRollupUptimeSchema,
} from "@/domain/check-rollups/check-rollup.schema.js";
import { MS_PER_MINUTE } from "@/utils/time.js";
export const ROLLUP_BUCKET_MINUTES = 15;
export const ROLLUP_BUCKET_MS = ROLLUP_BUCKET_MINUTES * MS_PER_MINUTE;
export const floorToRollupBucket = (ms: number): number => Math.floor(ms / ROLLUP_BUCKET_MS) * ROLLUP_BUCKET_MS;

export const ROLLUP_DAILY_BUCKET_MINUTES = 24 * 60;
export const RollupBucketMinutes = [ROLLUP_BUCKET_MINUTES, ROLLUP_DAILY_BUCKET_MINUTES] as const;
export type RollupBucketMinutes = (typeof RollupBucketMinutes)[number];

export const ROLLUP_REROLL_HOURS = 2;
export const ROLLUP_CHUNK_HOURS = 24;
export const ROLLUP_RETENTION_MARGIN_HOURS = 2;
export const ROLLUP_RAW_TAIL_HOURS = 2;

export type CheckRollupUptime = z.infer<typeof checkRollupUptimeSchema>;
export type CheckRollupSumCount = z.infer<typeof checkRollupSumCountSchema>;
export type CheckRollupChangeSeconds = z.infer<typeof checkRollupChangeSecondsSchema>;
export type CheckRollupHardwareDisk = z.infer<typeof checkRollupHardwareDiskSchema>;
export type CheckRollupHardwareInterface = z.infer<typeof checkRollupHardwareInterfaceSchema>;
export type CheckRollupHardwareRaid = z.infer<typeof checkRollupHardwareRaidSchema>;
export type CheckRollupHardware = z.infer<typeof checkRollupHardwareSchema>;
export type CheckRollup = z.infer<typeof checkRollupSchema>;

export type HardwareMonitorInterval = {
	monitorId: string;
	intervalMs: number;
};

export type UptimeRollupBucket = {
	_id: string;
	totalChecks: number;
	upChecks: number;
	downChecks: number;
	responseTimeSum: number;
	responseTimeCount: number;
	upResponseTimeSum: number;
	upResponseTimeCount: number;
	downResponseTimeSum: number;
	downResponseTimeCount: number;
} & CheckRollupUptime;
