import type { Monitor } from "@/domain/monitors/monitor.type.js";
import type { Check } from "@/domain/checks/check.type.js";
import { AppError } from "@/utils/AppError.js";
import { getDateForRange } from "@/utils/dataUtils.js";
import type { IIncidentsRepository } from "@/domain/incidents/incident.repository.interface.js";
import type { IMonitorsRepository } from "@/domain/monitors/monitor.repository.interface.js";
import type { IUsersRepository } from "@/domain/users/user.repository.interface.js";
import type { Incident, IncidentSummary, IncidentSummaryItem } from "@/domain/incidents/incident.type.js";
import type { UserResponse } from "@/domain/users/user.type.js";
import type { MonitorActionDecision } from "@/worker/worker.interface.js";
import type { INotificationMessageBuilder } from "@/domain/notifications/notification.message-builder.js";
import type { ILogger } from "@/utils/logger/logger.js";
import { DateRange } from "@/types/query.js";
import { incidentErrors } from "@/domain/incidents/incident.errors.js";
import { MS_PER_DAY } from "@/utils/time.js";

const SERVICE_NAME = "incidentService";

export type IncidentHandlingResult = {
	incident: Incident | null;
	created: boolean;
};

export interface IIncidentService {
	handleIncident(monitor: Monitor, decision: MonitorActionDecision, check: Check): Promise<Incident | null>;
	handleIncidentWithOutcome(monitor: Monitor, decision: MonitorActionDecision, check: Check): Promise<IncidentHandlingResult>;
	resolveIncident(incidentId: string, userId: string, teamId: string, comment?: string, userEmail?: string): Promise<Incident>;
	getIncidentsByTeam(
		teamId: string,
		sortOrder: string,
		dateRange: DateRange,
		page: number,
		rowsPerPage: number,
		status: boolean | undefined,
		monitorId: string | undefined,
		resolutionType: string | undefined
	): Promise<{ incidents: Incident[]; count: number }>;
	getIncidentSummary(teamId: string, limit: number): Promise<IncidentSummary>;
	getIncidentById(incidentId: string, teamId: string): Promise<{ incident: Incident; monitor: Monitor; user: UserResponse | null }>;
	getUnseenCount(teamId: string, userId: string): Promise<number>;
	getUnseenIncidents(teamId: string, userId: string, days?: number): Promise<IncidentSummaryItem[]>;
}

export class IncidentService implements IIncidentService {
	static SERVICE_NAME = SERVICE_NAME;

	private logger: ILogger;
	private incidentsRepository: IIncidentsRepository;
	private monitorsRepository: IMonitorsRepository;
	private usersRepository: IUsersRepository;
	private notificationMessageBuilder: INotificationMessageBuilder;

	constructor(
		logger: ILogger,
		incidentsRepository: IIncidentsRepository,
		monitorsRepository: IMonitorsRepository,
		usersRepository: IUsersRepository,
		notificationMessageBuilder: INotificationMessageBuilder
	) {
		this.logger = logger.child({ service: SERVICE_NAME });
		this.incidentsRepository = incidentsRepository;
		this.monitorsRepository = monitorsRepository;
		this.usersRepository = usersRepository;
		this.notificationMessageBuilder = notificationMessageBuilder;
	}

	handleIncident = async (monitor: Monitor, decision: MonitorActionDecision, check: Check): Promise<Incident | null> => {
		const { incident } = await this.handleIncidentWithOutcome(monitor, decision, check);
		return incident;
	};

	handleIncidentWithOutcome = async (monitor: Monitor, decision: MonitorActionDecision, check: Check): Promise<IncidentHandlingResult> => {
		const { transition } = decision;
		if (transition === null) return { incident: null, created: false };

		const activeIncident = await this.incidentsRepository.findActiveByMonitorId(monitor.id, monitor.teamId);

		switch (transition) {
			case "status_down":
			case "threshold_breach": {
				if (activeIncident) return { incident: activeIncident, created: false };
				// A threshold breach has no HTTP status
				const isBreach = transition === "threshold_breach";
				const incident = await this.incidentsRepository.create({
					monitorId: monitor.id,
					teamId: monitor.teamId,
					startTime: Date.now().toString(),
					status: true,
					statusCode: isBreach ? 9999 : check.statusCode,
					message: isBreach ? this.notificationMessageBuilder.buildThresholdBreachMessage(monitor, check, decision.thresholdBreaches) : undefined,
				});
				return { incident, created: true };
			}
			case "status_up":
			case "threshold_resolved": {
				if (!activeIncident) return { incident: null, created: false };
				activeIncident.status = false;
				activeIncident.endTime = Date.now().toString();
				activeIncident.resolutionType = "automatic";
				const incident = await this.incidentsRepository.updateById(activeIncident.id, activeIncident.teamId, activeIncident);
				return { incident, created: false };
			}
		}
	};

	resolveIncident = async (incidentId: string, userId: string, teamId: string, comment?: string, userEmail?: string) => {
		try {
			const incident = await this.incidentsRepository.findActiveByIncidentId(incidentId, teamId);

			if (!incident) {
				throw new AppError(incidentErrors.notFound, { service: SERVICE_NAME });
			}

			if (incident.status === false) {
				throw new AppError(incidentErrors.alreadyResolved, { service: SERVICE_NAME });
			}

			incident.resolutionType = "manual";
			incident.status = false;
			incident.resolvedBy = userId;
			incident.resolvedByEmail = userEmail || null;
			incident.comment = comment || null;
			incident.endTime = Date.now().toString();

			const resolvedIncident = await this.incidentsRepository.updateById(incident.id, teamId, incident);

			this.logger.debug({ incidentId: resolvedIncident.id }, "Incident manually resolved by user");

			return resolvedIncident;
		} catch (error: unknown) {
			this.logger.error({ err: error, incidentId }, "Failed to resolve incident");
			throw error;
		}
	};

	getIncidentsByTeam = async (
		teamId: string,
		sortOrder: string,
		dateRange: DateRange,
		page: number,
		rowsPerPage: number,
		status: boolean | undefined,
		monitorId: string | undefined,
		resolutionType: string | undefined
	) => {
		try {
			const startDate = getDateForRange(dateRange);
			const parsedPage = page ?? 0;
			const parsedRowsPerPage = rowsPerPage ?? 20;

			const incidents = await this.incidentsRepository.findByTeamId(
				teamId,
				startDate,
				parsedPage,
				parsedRowsPerPage,
				sortOrder,
				status,
				monitorId,
				resolutionType
			);

			const count = await this.incidentsRepository.countByTeamId(teamId, startDate, status, monitorId, resolutionType);

			return { incidents, count };
		} catch (error: unknown) {
			this.logger.error({ err: error, teamId }, "Failed to get incidents for team");
			throw error;
		}
	};

	getIncidentSummary = async (teamId: string, limit: number) => {
		try {
			const summary = await this.incidentsRepository.findSummaryByTeamId(teamId, limit);
			return summary;
		} catch (error: unknown) {
			this.logger.error({ err: error, teamId }, "Failed to get incident summary");
			throw error;
		}
	};

	getIncidentById = async (incidentId: string, teamId: string) => {
		try {
			const incident = await this.incidentsRepository.findById(incidentId, teamId);
			const monitor = await this.monitorsRepository.findById(incident.monitorId, teamId);
			let user = null;
			if (incident.resolvedBy) {
				user = await this.usersRepository.findById(incident.resolvedBy);
			}
			return { incident, monitor, user };
		} catch (error: unknown) {
			this.logger.error({ err: error, incidentId }, "Failed to get incident");
			throw error;
		}
	};

	private getSeenAt = async (userId: string): Promise<Date> => {
		const user = await this.usersRepository.findById(userId);
		return new Date(user.notificationsSeenAt ?? user.createdAt);
	};

	getUnseenCount = async (teamId: string, userId: string) => {
		const since = await this.getSeenAt(userId);
		return await this.incidentsRepository.countUnseenByTeamId(teamId, since);
	};

	private getListSince = async (userId: string, days?: number): Promise<Date> => {
		if (days !== undefined) {
			return new Date(Date.now() - days * MS_PER_DAY);
		}
		return await this.getSeenAt(userId);
	};

	getUnseenIncidents = async (teamId: string, userId: string, days?: number) => {
		const since = await this.getListSince(userId, days);
		return await this.incidentsRepository.findUnseenByTeamId(teamId, since);
	};
}
