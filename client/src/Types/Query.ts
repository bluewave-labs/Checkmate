export const DateRanges = [
	"recent",
	"hour",
	"day",
	"week",
	"month",
	"year",
	"all",
] as const;
export type DateRange = (typeof DateRanges)[number];

const HOURS_PER_DAY = 24;

export const DateRangeDays: Record<DateRange, number> = {
	recent: 2 / HOURS_PER_DAY,
	hour: 1 / HOURS_PER_DAY,
	day: 1,
	week: 7,
	month: 30,
	year: 365,
	all: Number.POSITIVE_INFINITY,
};

export const DefaultHeaderDateRanges = [
	"recent",
	"day",
	"week",
	"month",
] as const satisfies readonly DateRange[];

export const LongDateRanges = ["year", "all"] as const satisfies readonly DateRange[];

export const DateRangesWithLongRanges = [
	...DefaultHeaderDateRanges,
	...LongDateRanges,
] as const satisfies readonly DateRange[];

export const isLongDateRange = (dateRange: DateRange): boolean =>
	LongDateRanges.some((range) => range === dateRange);

export const SortOrders = ["asc", "desc"] as const;
export type SortOrder = (typeof SortOrders)[number];
