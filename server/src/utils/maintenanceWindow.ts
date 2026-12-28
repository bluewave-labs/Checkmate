import type { MaintenanceWindow } from "@/domain/maintenance-windows/maintenance-window.type.js";

export const isWindowActive = (window: MaintenanceWindow, now: Date = new Date()): boolean => {
	if (!window.active) {
		return false;
	}

	const start = new Date(window.start).getTime();
	const duration = new Date(window.end).getTime() - start;
	const elapsed = now.getTime() - start;
	if (elapsed < 0) {
		return false;
	}

	const sinceLatestStart = window.repeat > 0 ? elapsed % window.repeat : elapsed;
	return sinceLatestStart <= duration;
};
