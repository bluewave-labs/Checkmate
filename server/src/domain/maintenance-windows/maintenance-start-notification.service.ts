import type { IMaintenanceWindowsRepository } from "@/domain/maintenance-windows/maintenance-window.repository.interface.js";
import type { IMonitorsRepository } from "@/domain/monitors/monitor.repository.interface.js";
import type { INotificationsRepository } from "@/domain/notifications/notification.repository.interface.js";
import type { INotificationsService } from "@/domain/notifications/notification.service.js";
import { getActiveWindowOccurrence } from "@/utils/maintenanceWindow.js";
import type { ILogger } from "@/utils/logger/logger.js";

export class MaintenanceStartNotificationService {
	constructor(
		private windows: IMaintenanceWindowsRepository,
		private monitors: IMonitorsRepository,
		private channels: INotificationsRepository,
		private notifications: INotificationsService,
		private logger: ILogger
	) {}

	handleJob = async (now = new Date()): Promise<void> => {
		for (const window of await this.windows.findStartNotificationCandidates(now)) {
			const occurrenceStart = getActiveWindowOccurrence(window, now);
			if (occurrenceStart === null || !window.startNotificationId || (window.lastStartNotificationAt ?? -Infinity) >= occurrenceStart) continue;

			try {
				const [channel] = await this.channels.findNotificationsByIds([window.startNotificationId]);
				if (!channel || channel.teamId !== window.teamId || channel.type === "pager_duty") continue;
				const monitors = await this.monitors.findByIds(window.monitorIds, { recentChecks: "none" });
				const affected = monitors.filter((monitor) => monitor.teamId === window.teamId);
				if (affected.length === 0 || !(await this.windows.claimStartNotification(window, occurrenceStart))) continue;

				// Claim before sending: provider retries cannot prove whether an external message was delivered.
				if (!(await this.notifications.sendMaintenanceStart(channel, window, occurrenceStart, affected))) {
					this.logger.warn({ windowId: window.id }, "Maintenance start notification failed");
				}
			} catch (error: unknown) {
				this.logger.warn({ err: error, windowId: window.id }, "Maintenance start notification failed");
			}
		}
	};
}
