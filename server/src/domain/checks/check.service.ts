import { Types } from "mongoose";
import { IChecksRepository } from "@/domain/checks/check.repository.interface.js";
import { ICheckRollupsRepository } from "@/domain/check-rollups/check-rollup.repository.interface.js";
import { IMonitorsRepository } from "@/domain/monitors/monitor.repository.interface.js";
import type { IGeoChecksRepository } from "@/domain/geo-checks/geo-check.repository.interface.js";
import type { Check, CheckErrorInfo, ChecksQueryResult, ChecksSummary, ILighthouseAudit } from "@/domain/checks/check.type.js";
import type { DockerStatusPayload, MonitorPayloadMap, MonitorStatusResponse } from "@/types/network.js";
import type { HardwareStatusPayload, PageSpeedStatusPayload } from "@/types/network.js";
import { ILogger } from "@/utils/logger/logger.js";
import { CheckFilter, DateRange } from "@/types/query.js";
import { CHECK_TTL_SENTINEL } from "@/domain/checks/check.type.js";
import { SECONDS_PER_DAY } from "@/utils/time.js";

const SERVICE_NAME = "checkService";
const CPU_USAGE_PATH = "cpu.usage_percent";
const CPU_FREE_PATH = "cpu.free_percent";

const unreadFieldPaths = (errors: CheckErrorInfo[] | undefined): Set<string> => {
	const paths = new Set((errors ?? []).flatMap((error) => error?.metric ?? []));
	if (paths.has(CPU_USAGE_PATH)) {
		paths.add(CPU_FREE_PATH);
	}
	return paths;
};

const readValue = (path: string, value: unknown, unread: ReadonlySet<string>): unknown => {
	if (unread.has(path)) {
		return null;
	}
	return value;
};

const withUnreadAsNull = <T extends object>(section: string, values: T | null | undefined, unread: ReadonlySet<string>): T | undefined => {
	if (!values) {
		return undefined;
	}
	return Object.fromEntries(Object.entries(values).map(([field, value]) => [field, readValue(`${section}.${field}`, value, unread)])) as T;
};

const isRetentionDays = (days: number): boolean => Number.isInteger(days) && days >= 1;
const toExpireAfterSeconds = (days: number): number | null => {
	if (days === CHECK_TTL_SENTINEL) return null;
	return days * SECONDS_PER_DAY;
};

export interface ICheckService {
	createChecks(checks: Check[]): Promise<Check[]>;
	toCheck(statusResponse: MonitorStatusResponse<MonitorPayloadMap[keyof MonitorPayloadMap]>): Check | undefined;
	getChecksByMonitor(params: {
		monitorId: string;
		teamId: string;
		sortOrder: string;
		dateRange: DateRange;
		page: number;
		rowsPerPage: number;
		filter?: CheckFilter;
		status?: boolean;
	}): Promise<ChecksQueryResult>;
	getChecksByTeam(params: {
		teamId: string;
		sortOrder: string;
		dateRange: DateRange;
		page: number;
		rowsPerPage: number;
		filter?: CheckFilter;
	}): Promise<ChecksQueryResult>;
	getChecksSummaryByTeamId(params: { teamId: string; dateRange: DateRange; monitorId?: string }): Promise<ChecksSummary>;
	deleteChecks(params: { monitorId: string; teamId: string }): Promise<number>;
	deleteChecksByTeamId(params: { teamId: string }): Promise<number>;
	applyRetention(checkTTLDays: number, rollupTTLDays: number): Promise<void>;
}

export class CheckService implements ICheckService {
	static SERVICE_NAME = SERVICE_NAME;

	private monitorsRepository: IMonitorsRepository;
	private checksRepository: IChecksRepository;
	private checkRollupsRepository: ICheckRollupsRepository;
	private geoChecksRepository: IGeoChecksRepository;
	private logger: ILogger;
	constructor(
		monitorsRepository: IMonitorsRepository,
		logger: ILogger,
		checksRepository: IChecksRepository,
		checkRollupsRepository: ICheckRollupsRepository,
		geoChecksRepository: IGeoChecksRepository
	) {
		this.monitorsRepository = monitorsRepository;
		this.logger = logger.child({ service: SERVICE_NAME });
		this.checksRepository = checksRepository;
		this.checkRollupsRepository = checkRollupsRepository;
		this.geoChecksRepository = geoChecksRepository;
	}

	createChecks = async (checks: Check[]) => {
		return this.checksRepository.createChecks(checks);
	};

	toCheck = (statusResponse: MonitorStatusResponse<MonitorPayloadMap[keyof MonitorPayloadMap]>): Check | undefined => {
		const { monitorId, teamId, type, status, responseTime, code, message, payload, timings } = statusResponse;

		const now = new Date().toISOString();
		const check: Check = {
			id: new Types.ObjectId().toString(),
			createdAt: now,
			updatedAt: now,
			metadata: {
				monitorId,
				teamId,
				type,
			},
			status,
			statusCode: code,
			responseTime: responseTime || 0,
			timings: timings,
			message,
		};

		if (type === "pagespeed") {
			const pageSpeedPayload = payload as PageSpeedStatusPayload | undefined;
			if (!pageSpeedPayload) {
				this.logger.warn("Failed to build check");
				return undefined;
			}
			const categories = pageSpeedPayload.lighthouseResult?.categories ?? {};
			const audits = pageSpeedPayload.lighthouseResult?.audits ?? {};
			const mapAudit = (audit: ILighthouseAudit | undefined) => {
				if (!audit || typeof audit !== "object") {
					return undefined;
				}
				return {
					id: audit.id,
					title: audit.title,
					score: typeof audit.score === "number" ? audit.score : (audit.score ?? null),
					displayValue: audit.displayValue,
					numericValue: typeof audit.numericValue === "number" ? audit.numericValue : undefined,
					numericUnit: audit.numericUnit,
				};
			};
			check.accessibility = (categories.accessibility?.score || 0) * 100;
			check.bestPractices = (categories["best-practices"]?.score || 0) * 100;
			check.seo = (categories.seo?.score || 0) * 100;
			check.performance = (categories.performance?.score || 0) * 100;
			check.audits = {
				cls: mapAudit(audits["cumulative-layout-shift"]),
				si: mapAudit(audits["speed-index"]),
				fcp: mapAudit(audits["first-contentful-paint"]),
				lcp: mapAudit(audits["largest-contentful-paint"]),
				tbt: mapAudit(audits["total-blocking-time"]),
			};
		}

		if (type === "hardware") {
			const hardwarePayload = payload as HardwareStatusPayload | undefined;
			const { cpu, memory, disk, host, net, raid } = hardwarePayload?.data ?? {};
			const errorsSource = Array.isArray(hardwarePayload?.errors)
				? hardwarePayload.errors
				: (hardwarePayload?.errors as { errors?: CheckErrorInfo[] } | undefined)?.errors;
			const unread = unreadFieldPaths(errorsSource);
			check.cpu = withUnreadAsNull("cpu", cpu, unread);
			check.memory = withUnreadAsNull("memory", memory, unread);
			check.disk = disk ?? undefined;
			check.host = withUnreadAsNull("host", host, unread);
			check.errors = errorsSource;
			check.capture = hardwarePayload?.capture;
			check.net = net ?? undefined;
			check.raid = raid ?? undefined;
		}

		if (type === "docker") {
			const dockerPayload = payload as DockerStatusPayload | undefined;
			check.containers = dockerPayload?.containers;
			check.containerSummary = dockerPayload?.summary;
		}
		return check;
	};

	getChecksByMonitor = async ({
		monitorId,
		teamId,
		sortOrder,
		dateRange,
		filter,
		page,
		rowsPerPage,
		status,
	}: {
		monitorId: string;
		teamId: string;
		sortOrder: string;
		dateRange: DateRange;
		page: number;
		rowsPerPage: number;
		status?: boolean;
		filter: CheckFilter;
	}) => {
		// For verification, throws an error if monitor doesn't belong to team
		await this.monitorsRepository.findById(monitorId, teamId);

		const parsedPage = page ?? 0;
		const parsedRowsPerPage = rowsPerPage ?? 5;

		const result = await this.checksRepository.findByMonitorId(monitorId, sortOrder, dateRange, parsedPage, parsedRowsPerPage, status, filter);

		return result;
	};

	getChecksByTeam = async ({
		teamId,
		sortOrder,
		dateRange,
		page,
		rowsPerPage,
		filter,
	}: {
		teamId: string;
		sortOrder: string;
		dateRange: DateRange;
		page: number;
		rowsPerPage: number;
		filter?: CheckFilter;
	}) => {
		const parsedPage = page ?? 0;
		const parsedRowsPerPage = rowsPerPage ?? 5;

		const checkData = await this.checksRepository.findByTeamId(sortOrder, dateRange, parsedPage, parsedRowsPerPage, teamId, filter);
		return checkData;
	};

	getChecksSummaryByTeamId = async ({ teamId, dateRange, monitorId }: { teamId: string; dateRange: DateRange; monitorId?: string }) => {
		const summary = await this.checksRepository.findSummaryByTeamId(teamId, dateRange, monitorId);
		return summary;
	};

	deleteChecks = async ({ monitorId, teamId }: { monitorId: string; teamId: string }) => {
		await this.monitorsRepository.findById(monitorId, teamId);
		const deletedCount = await this.checksRepository.deleteByMonitorId(monitorId);
		await this.checkRollupsRepository.deleteByMonitorId(monitorId);
		return deletedCount;
	};
	deleteChecksByTeamId = async ({ teamId }: { teamId: string }) => {
		const deletedCount = await this.checksRepository.deleteByTeamId(teamId);
		await this.checkRollupsRepository.deleteByTeamId(teamId);
		return deletedCount;
	};

	private applyRawRetention = async (
		repository: IChecksRepository | IGeoChecksRepository,
		label: string,
		expireAfterSeconds: number | null
	): Promise<void> => {
		try {
			const ttlApplied = await repository.setExpireAfterSeconds(expireAfterSeconds);
			if (ttlApplied || expireAfterSeconds === null) return;
			await repository.deleteOlderThan(new Date(Date.now() - expireAfterSeconds * 1000));
		} catch (error: unknown) {
			this.logger.error(
				{ err: error },
				`${label} retention not applied. If the database user lacks the collMod privilege, grant it or upgrade to MongoDB 7.0 or later`
			);
		}
	};

	applyRetention = async (checkTTLDays: number, rollupTTLDays: number): Promise<void> => {
		if (!isRetentionDays(checkTTLDays)) {
			this.logger.error({ checkTTL: checkTTLDays }, "Check retention not applied: checkTTL must be a whole number of days");
			return;
		}
		const expireAfterSeconds = toExpireAfterSeconds(checkTTLDays);
		await this.applyRawRetention(this.checksRepository, "Check", expireAfterSeconds);
		await this.applyRawRetention(this.geoChecksRepository, "Geo check", expireAfterSeconds);

		if (!isRetentionDays(rollupTTLDays)) {
			this.logger.error({ rollupTTL: rollupTTLDays }, "Check rollup retention not applied: rollupTTL must be a whole number of days");
			return;
		}
		await this.applyRollupsRetention(toExpireAfterSeconds(Math.max(checkTTLDays, rollupTTLDays)));
	};

	private applyRollupsRetention = async (expireAfterSeconds: number | null): Promise<void> => {
		if (expireAfterSeconds === null) return;
		try {
			await this.checkRollupsRepository.deleteOlderThan(new Date(Date.now() - expireAfterSeconds * 1000));
		} catch (error: unknown) {
			this.logger.error({ err: error }, "Check rollup retention not applied");
		}
	};
}
