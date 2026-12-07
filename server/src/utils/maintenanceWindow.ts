import type { MaintenanceWindow } from "@/domain/maintenance-windows/maintenance-window.type.js";

export const getActiveWindowOccurrence = (window: MaintenanceWindow, now: Date = new Date()): number | null => {
	if (!window.active) return null;

	const start = Date.parse(window.start);
	const duration = Date.parse(window.end) - start;
	const elapsed = now.getTime() - start;
	if (!(elapsed >= 0) || !(duration >= 0)) return null;

	const period = Math.trunc(window.repeat);
	const offset = period > 0 ? Math.floor(elapsed / period) * period : 0;
	return elapsed - offset <= duration ? start + offset : null;
};

export const isWindowActive = (window: MaintenanceWindow, now: Date = new Date()): boolean => getActiveWindowOccurrence(window, now) !== null;
