import { IMaintenanceWindowsRepository } from "@/domain/maintenance-windows/maintenance-window.repository.interface.js";
import { IMonitorsRepository } from "@/domain/monitors/monitor.repository.interface.js";
import { IJobsRepository } from "@/domain/jobs/job.repository.interface.js";
import type { DurationUnit, MaintenanceWindow } from "@/domain/maintenance-windows/maintenance-window.type.js";
import { AppError } from "@/utils/AppError.js";
import { isWindowActive } from "@/utils/maintenanceWindow.js";
import { IJobScheduler } from "@/worker/worker.interface.js";
import { maintenanceWindowErrors } from "@/domain/maintenance-windows/maintenance-window.errors.js";
import type { INotificationsRepository } from "@/domain/notifications/notification.repository.interface.js";

const SERVICE_NAME = "maintenanceWindowService";

export interface IMaintenanceWindowService {
	createMaintenanceWindow(params: {
		teamId: string;
		monitorIDs: string[];
		startNotificationId?: string | null;
		name: string;
		active: boolean;
		duration: number;
		durationUnit: DurationUnit;
		repeat: number;
		start: string;
		end: string;
	}): Promise<void>;
	getMaintenanceWindowById(params: { id: string; teamId: string }): Promise<MaintenanceWindow>;
	getMaintenanceWindowsByTeamId(params: {
		teamId: string;
		active?: boolean;
		page?: number;
		rowsPerPage?: number;
		field?: string;
		order?: string;
	}): Promise<{ maintenanceWindows: MaintenanceWindow[]; maintenanceWindowCount: number }>;
	getMaintenanceWindowsByMonitorId(params: { monitorId: string; teamId: string }): Promise<MaintenanceWindow[]>;
	deleteMaintenanceWindow(params: { id: string; teamId: string }): Promise<MaintenanceWindow>;
	editMaintenanceWindow(params: {
		id: string;
		teamId: string;
		body: Partial<Omit<MaintenanceWindow, "monitorIds">> & { monitors?: string[] };
	}): Promise<MaintenanceWindow>;
}

export class MaintenanceWindowService implements IMaintenanceWindowService {
	static SERVICE_NAME = SERVICE_NAME;
	private monitorsRepository: IMonitorsRepository;
	private maintenanceWindowsRepository: IMaintenanceWindowsRepository;
	private jobsRepository: IJobsRepository;
	private scheduler: IJobScheduler;
	private readonly notificationsRepository: INotificationsRepository;

	constructor({
		monitorsRepository,
		maintenanceWindowsRepository,
		notificationsRepository,
		jobsRepository,
		scheduler,
	}: {
		monitorsRepository: IMonitorsRepository;
		maintenanceWindowsRepository: IMaintenanceWindowsRepository;
		notificationsRepository: INotificationsRepository;
		jobsRepository: IJobsRepository;
		scheduler: IJobScheduler;
	}) {
		this.monitorsRepository = monitorsRepository;
		this.maintenanceWindowsRepository = maintenanceWindowsRepository;
		this.jobsRepository = jobsRepository;
		this.scheduler = scheduler;
		this.notificationsRepository = notificationsRepository;
	}

	private validateStartNotification = async (id: string | null | undefined, teamId: string): Promise<void> => {
		if (!id) return;
		const [channel] = await this.notificationsRepository.findNotificationsByIds([id]);
		if (!channel || channel.teamId !== teamId || channel.type === "pager_duty") {
			throw new AppError(maintenanceWindowErrors.invalidStartNotification, { service: SERVICE_NAME });
		}
	};

	private flipMonitorsLeavingMaintenance = async (monitorIds: string[], teamId: string, excludeWindowId: string, now: Date): Promise<void> => {
		if (monitorIds.length === 0) return;

		const otherWindows = await this.maintenanceWindowsRepository.findByMonitorIds(monitorIds, teamId, excludeWindowId);
		const stillCovered = new Set<string>();
		for (const otherWindow of otherWindows) {
			if (!isWindowActive(otherWindow, now)) continue;
			for (const monitorId of otherWindow.monitorIds) {
				if (monitorIds.includes(monitorId)) stillCovered.add(monitorId);
			}
		}

		const toInitializing = monitorIds.filter((monitorId) => !stillCovered.has(monitorId));
		if (toInitializing.length > 0) {
			await this.monitorsRepository.updateByIds(toInitializing, teamId, { status: "initializing" }, ["paused"]);

			const monitors = await this.monitorsRepository.findByIds(toInitializing, {
				recentChecks: "none",
			});
			const heartbeatIds = monitors.filter((m) => m.type === "heartbeat").map((m) => m.id);
			const probeIds = toInitializing.filter((id) => !heartbeatIds.includes(id));

			// Rearm jobs to run soon (now + jitter to avoid herding)
			await this.jobsRepository.markMonitorsDue(probeIds, now.getTime());
			await this.jobsRepository.rescheduleOverdueChecks(heartbeatIds, now.getTime());

			// Wake the (possibly idle, backed-off) loops so the rearmed jobs run promptly instead of waiting up to POLL_MAX_MS
			this.scheduler.wake("check");
			this.scheduler.wake("geo-check");
		}
	};

	createMaintenanceWindow = async ({
		teamId,
		monitorIDs,
		startNotificationId,
		name,
		active,
		duration,
		durationUnit,
		repeat,
		start,
		end,
	}: {
		teamId: string;
		monitorIDs: string[];
		startNotificationId?: string | null;
		name: string;
		active: boolean;
		duration: number;
		durationUnit: DurationUnit;
		repeat: number;
		start: string;
		end: string;
	}) => {
		const monitors = await this.monitorsRepository.findByIds(monitorIDs, { recentChecks: "none" });

		const unauthorizedMonitors = monitors.filter((monitor) => monitor.teamId !== teamId);

		if (unauthorizedMonitors.length > 0) {
			throw new AppError(maintenanceWindowErrors.monitorNotOnTeam, {
				service: SERVICE_NAME,
			});
		}

		await this.validateStartNotification(startNotificationId, teamId);
		const created = await this.maintenanceWindowsRepository.create({
			teamId,
			...(startNotificationId !== undefined ? { startNotificationId } : {}),
			monitorIds: monitorIDs,
			name: name,
			active: active,
			duration: duration,
			durationUnit: durationUnit,
			repeat: repeat,
			start: start,
			end: end,
		});

		if (isWindowActive(created)) {
			await this.monitorsRepository.updateByIds(created.monitorIds, teamId, { status: "maintenance" }, ["paused"]);
		}
	};

	getMaintenanceWindowById = async ({ id, teamId }: { id: string; teamId: string }) => {
		return await this.maintenanceWindowsRepository.findById(id, teamId);
	};

	getMaintenanceWindowsByTeamId = async ({
		teamId,
		active,
		page,
		rowsPerPage,
		field,
		order,
	}: {
		teamId: string;
		active?: boolean;
		page?: number;
		rowsPerPage?: number;
		field?: string;
		order?: string;
	}) => {
		page = page ?? 0;
		rowsPerPage = rowsPerPage ?? 10;

		const maintenanceWindows = await this.maintenanceWindowsRepository.findByTeamId(teamId, page, rowsPerPage, field, order, active);
		const maintenanceWindowCount = await this.maintenanceWindowsRepository.countByTeamId(teamId, active);
		return { maintenanceWindows, maintenanceWindowCount };
	};

	getMaintenanceWindowsByMonitorId = async ({ monitorId, teamId }: { monitorId: string; teamId: string }) => {
		return await this.maintenanceWindowsRepository.findByMonitorId(monitorId, teamId);
	};

	deleteMaintenanceWindow = async ({ id, teamId }: { id: string; teamId: string }) => {
		const deleted = await this.maintenanceWindowsRepository.deleteById(id, teamId);

		const now = new Date();
		if (isWindowActive(deleted, now)) {
			await this.flipMonitorsLeavingMaintenance(deleted.monitorIds, teamId, deleted.id, now);
		}

		return deleted;
	};

	editMaintenanceWindow = async ({
		id,
		teamId,
		body,
	}: {
		id: string;
		teamId: string;
		body: Partial<Omit<MaintenanceWindow, "monitorIds">> & { monitors?: string[] };
	}) => {
		const existing = await this.maintenanceWindowsRepository.findById(id, teamId);

		const { monitors, ...rest } = body;
		const update: Partial<MaintenanceWindow> = rest;
		if (update.startNotificationId !== existing.startNotificationId) {
			await this.validateStartNotification(update.startNotificationId, teamId);
		}

		if (monitors !== undefined) {
			const monitorDocs = await this.monitorsRepository.findByIds(monitors, { recentChecks: "none" });
			const unauthorizedMonitors = monitorDocs.filter((monitor) => monitor.teamId !== teamId);
			if (unauthorizedMonitors.length > 0) {
				throw new AppError(maintenanceWindowErrors.monitorNotOnTeam, {
					service: SERVICE_NAME,
				});
			}
			update.monitorIds = monitors;
		}

		const updated = await this.maintenanceWindowsRepository.updateById(id, teamId, update);

		const now = new Date();
		const wasActive = isWindowActive(existing, now);
		const isActive = isWindowActive(updated, now);

		const enteringMaintenance = isActive ? updated.monitorIds.filter((monitorId) => !wasActive || !existing.monitorIds.includes(monitorId)) : [];

		const leavingCandidates = wasActive ? existing.monitorIds.filter((monitorId) => !isActive || !updated.monitorIds.includes(monitorId)) : [];

		if (enteringMaintenance.length > 0) {
			await this.monitorsRepository.updateByIds(enteringMaintenance, teamId, { status: "maintenance" }, ["paused"]);
		}

		if (leavingCandidates.length > 0) {
			await this.flipMonitorsLeavingMaintenance(leavingCandidates, teamId, existing.id, now);
		}

		return updated;
	};
}
