import type { z } from "zod";
import type {
	checkRollupChangeSecondsSchema,
	checkRollupHardwareDiskSchema,
	checkRollupHardwareInterfaceSchema,
	checkRollupHardwareRaidSchema,
	checkRollupHardwareSchema,
	checkRollupPageSpeedSchema,
	checkRollupDockerContainerSchema,
	checkRollupDockerSchema,
	checkRollupSchema,
	checkRollupSumCountSchema,
	checkRollupUptimeSchema,
	checkRollupGeoContinentSchema,
	checkRollupGeoSchema,
} from "@/domain/check-rollups/check-rollup.schema.js";
import { MS_PER_DAY, MS_PER_HOUR } from "@/utils/time.js";
export const ROLLUP_BUCKET_MS = MS_PER_DAY;
export const ROLLUP_JOB_INTERVAL_MS = MS_PER_HOUR;
export const floorToRollupBucket = (ms: number): number => Math.floor(ms / ROLLUP_BUCKET_MS) * ROLLUP_BUCKET_MS;

export const ROLLUP_REROLL_HOURS = 2;
export const ROLLUP_CHUNK_HOURS = 24;
export const ROLLUP_RETENTION_MARGIN_HOURS = 2;
export const ROLLUP_RAW_TAIL_HOURS = 2;
export const ROLLUP_TTL_DEFAULT_DAYS = 365;

export type CheckRollupUptime = z.infer<typeof checkRollupUptimeSchema>;
export type CheckRollupGeoContinent = z.infer<typeof checkRollupGeoContinentSchema>;
export type CheckRollupGeo = z.infer<typeof checkRollupGeoSchema>;
export type CheckRollupSumCount = z.infer<typeof checkRollupSumCountSchema>;
export type CheckRollupChangeSeconds = z.infer<typeof checkRollupChangeSecondsSchema>;
export type CheckRollupHardwareDisk = z.infer<typeof checkRollupHardwareDiskSchema>;
export type CheckRollupHardwareInterface = z.infer<typeof checkRollupHardwareInterfaceSchema>;
export type CheckRollupHardwareRaid = z.infer<typeof checkRollupHardwareRaidSchema>;
export type CheckRollupHardware = z.infer<typeof checkRollupHardwareSchema>;
export type CheckRollupPageSpeed = z.infer<typeof checkRollupPageSpeedSchema>;
export type CheckRollupDockerContainer = z.infer<typeof checkRollupDockerContainerSchema>;
export type CheckRollupDocker = z.infer<typeof checkRollupDockerSchema>;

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
