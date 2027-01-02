import { RawOnlyDateRanges, type DateRange } from "@/types/query.js";
import { MS_PER_HOUR, MS_PER_DAY, MS_PER_WEEK } from "@/utils/time.js";

export const usesRollups = (dateRange: DateRange): boolean => !RawOnlyDateRanges.some((range) => range === dateRange);

export const getDateForRange = (dateRange: DateRange): Date => {
	const now = Date.now();
	switch (dateRange) {
		case "recent":
			return new Date(now - 2 * MS_PER_HOUR);
		case "hour":
			return new Date(now - MS_PER_HOUR);
		case "day":
			return new Date(now - MS_PER_DAY);
		case "week":
			return new Date(now - MS_PER_WEEK);
		case "month":
			return new Date(now - 30 * MS_PER_DAY);
		case "year":
			return new Date(now - 365 * MS_PER_DAY);
		case "all":
			return new Date(0);
		default:
			return new Date(0);
	}
};

export const getDateFormat = (dateRange: DateRange): string => {
	const formatLookup = {
		hour: "%Y-%m-%dT%H:%M:00Z",
		recent: "%Y-%m-%dT%H:%M:00Z",
		day: "%Y-%m-%dT%H:00:00Z",
		week: "%Y-%m-%dT00:00:00Z",
		month: "%Y-%m-%dT00:00:00Z",
		year: "%Y-%m-%dT00:00:00Z",
		all: "%Y-%m-%dT00:00:00Z",
	};
	return formatLookup[dateRange];
};
