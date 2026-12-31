import type { MaintenanceWindow } from "@/domain/maintenance-windows/maintenance-window.type.js";

export interface MaintenanceWindowOccurrence {
	start: string;
	end: string;
	isActive: boolean;
}

export const getCurrentOrNextOccurrence = (window: MaintenanceWindow, now: Date = new Date()): MaintenanceWindowOccurrence | null => {
	if (!window.active) {
		return null;
	}

	const start = new Date(window.start).getTime();
	const end = new Date(window.end).getTime();
	const nowMs = now.getTime();
	if (Number.isNaN(start) || Number.isNaN(end) || Number.isNaN(nowMs) || end <= start) {
		return null;
	}

	const duration = end - start;
	if (nowMs < start) {
		return {
			start: new Date(start).toISOString(),
			end: new Date(end).toISOString(),
			isActive: false,
		};
	}

	const isRecurring = typeof window.repeat === "number" && Number.isFinite(window.repeat) && window.repeat > 0;
	if (!isRecurring) {
		if (nowMs <= end) {
			return {
				start: new Date(start).toISOString(),
				end: new Date(end).toISOString(),
				isActive: true,
			};
		}
		return null;
	}

	const elapsed = nowMs - start;
	const occurrenceIndex = Math.floor(elapsed / window.repeat);
	const isActive = elapsed % window.repeat <= duration;
	const targetIndex = isActive ? occurrenceIndex : occurrenceIndex + 1;
	const occurrenceStart = start + targetIndex * window.repeat;
	const occurrenceEnd = occurrenceStart + duration;

	const occurrenceStartDate = new Date(occurrenceStart);
	const occurrenceEndDate = new Date(occurrenceEnd);

	if (
		Number.isNaN(occurrenceStartDate.getTime()) ||
		Number.isNaN(occurrenceEndDate.getTime())
	) {
		return null;
	}

	return {
		start: occurrenceStartDate.toISOString(),
		end: occurrenceEndDate.toISOString(),
		isActive,
	};
};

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
