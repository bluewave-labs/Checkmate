import type {
	DockerChecksResult,
	DockerContainerStats,
	HardwareMetrics,
	PageSpeedChecksResult,
	UptimeChecksResult,
} from "@/domain/checks/check.type.js";
import type { UptimeDetailsSupportedType } from "@/domain/monitors/monitor.type.js";
import type { DateRange } from "@/types/query.js";
import type { GeoContinent, GroupedGeoCheck } from "@/domain/geo-checks/geo-check.type.js";
import type { HardwareMonitorInterval } from "@/domain/check-rollups/check-rollup.type.js";

export interface ICheckRollupsRepository {
	// write
	rollUp(from: Date, to: Date, hardwareIntervals?: HardwareMonitorInterval[]): Promise<void>;
	rollUpHardware(from: Date, to: Date, hardwareIntervals?: HardwareMonitorInterval[]): Promise<void>;
	// single fetch
	findLatestBucketStart(): Promise<Date | null>;
	// collection fetch
	findUptimeDateRange(monitorId: string, monitorType: UptimeDetailsSupportedType, dateRange: DateRange): Promise<UptimeChecksResult>;
	findGeoDateRange(monitorId: string, dateRange: DateRange, continents?: GeoContinent[]): Promise<GroupedGeoCheck[]>;
	findHardwareMetrics(monitorId: string, dateRange: DateRange, intervalMs: number): Promise<HardwareMetrics>;
	findPageSpeedDateRange(monitorId: string, dateRange: DateRange): Promise<PageSpeedChecksResult>;
	findDockerDateRange(monitorId: string, dateRange: DateRange): Promise<DockerChecksResult>;
	findDockerContainerChecks(monitorId: string, containerName: string, dateRange: DateRange): Promise<Omit<DockerContainerStats, "restartsInRange">>;
	// delete
	deleteByMonitorId(monitorId: string): Promise<number>;
	deleteByTeamId(teamId: string): Promise<number>;
	deleteByMonitorIdsNotIn(monitorIds: string[]): Promise<number>;
	deleteOlderThan(cutoff: Date): Promise<number>;
}
