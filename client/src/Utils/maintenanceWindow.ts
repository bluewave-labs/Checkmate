import dayjs from "dayjs";
import { formatDuration } from "@/Utils/TimeUtils";

export const getTimeToNextWindow = (
	startTime: string,
	endTime: string,
	repeat: number
): string => {
	const now = dayjs();
	let start = dayjs(startTime);
	let end = dayjs(endTime);

	// For repeating windows, advance to next occurrence
	if (repeat > 0) {
		while (end.isBefore(now)) {
			start = start.add(repeat, "milliseconds");
			end = end.add(repeat, "milliseconds");
		}
	}

	// Currently in maintenance window
	if (now.isAfter(start) && now.isBefore(end)) {
		return "In maintenance window";
	}

	// Window is in the future
	if (start.isAfter(now)) {
		return formatDuration(start.diff(now));
	}

	return "N/A";
};
