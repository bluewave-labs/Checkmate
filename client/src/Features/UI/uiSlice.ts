import { dashboardCardKeys, type DashboardCardKey } from "@/Types/Dashboard";
import type { SortOrder } from "@/Types/Query";
import type { TimeFormat } from "@/Utils/TimeUtils";
import { createSlice, type PayloadAction } from "@reduxjs/toolkit";

type ThemeMode = "light" | "dark";
type ChartType = "histogram" | "line";

type TableName =
	| "monitors"
	| "team"
	| "maintenance"
	| "infrastructure"
	| "logs"
	| "pagespeed"
	| "docker";

interface TableState {
	rowsPerPage: number;
	sortField?: string;
	sortOrder?: SortOrder;
}

interface SidebarState {
	collapsed: boolean;
}

interface UIState {
	monitors: TableState;
	pagespeed: TableState;
	team: TableState;
	maintenance: TableState;
	infrastructure: TableState;
	docker: TableState;
	logs: TableState;
	sidebar: SidebarState;
	mode: ThemeMode;
	showURL: boolean;
	timezone: string;
	timeFormat: TimeFormat;
	distributedUptimeEnabled: boolean;
	language: string;
	starPromptOpen: boolean;
	chartType: ChartType;
	dashboardHiddenCards: DashboardCardKey[];
	dashboardCardOrder: DashboardCardKey[];
	dashboardUptimeOrder: SortOrder;
	openMonitorGroups: Partial<Record<TableName, string[]>>;
}

const initialMode: ThemeMode = window?.matchMedia?.("(prefers-color-scheme: dark)")
	?.matches
	? "dark"
	: "light";

const initialState: UIState = {
	monitors: {
		rowsPerPage: 10,
	},
	pagespeed: {
		rowsPerPage: 10,
	},
	team: {
		rowsPerPage: 5,
	},
	maintenance: {
		rowsPerPage: 5,
	},
	infrastructure: {
		rowsPerPage: 5,
	},
	docker: {
		rowsPerPage: 5,
	},
	logs: {
		rowsPerPage: 15,
	},
	sidebar: {
		collapsed: false,
	},
	mode: initialMode,
	showURL: false,
	timezone: "",
	timeFormat: "24h",
	distributedUptimeEnabled: false,
	language: "en",
	starPromptOpen: true,
	chartType: "histogram",
	dashboardHiddenCards: [],
	dashboardCardOrder: [...dashboardCardKeys],
	dashboardUptimeOrder: "asc",
	openMonitorGroups: {},
};

const uiSlice = createSlice({
	name: "ui",
	initialState,
	reducers: {
		setDistributedUptimeEnabled: (state, action: PayloadAction<boolean>) => {
			state.distributedUptimeEnabled = action.payload;
		},
		setRowsPerPage: (
			state,
			action: PayloadAction<{ table: TableName; value: number }>
		) => {
			const { table, value } = action.payload;
			state[table].rowsPerPage = value;
		},
		setTableSort: (
			state,
			action: PayloadAction<{ table: TableName; field: string; order: SortOrder }>
		) => {
			const { table, field, order } = action.payload;
			state[table].sortField = field;
			state[table].sortOrder = order;
		},
		toggleSidebar: (state) => {
			state.sidebar.collapsed = !state.sidebar.collapsed;
		},
		setCollapsed: (state, action: PayloadAction<{ collapsed: boolean }>) => {
			state.sidebar.collapsed = action.payload.collapsed;
		},
		setMode: (state, action: PayloadAction<ThemeMode>) => {
			state.mode = action.payload;
		},
		setShowURL: (state, action: PayloadAction<boolean>) => {
			state.showURL = action.payload;
		},

		// An empty timezone means "use the browser timezone" (see resolveTimezone)
		setTimezone: (state, action: PayloadAction<{ timezone: string }>) => {
			state.timezone = action.payload.timezone;
		},
		setTimeFormat: (state, action: PayloadAction<TimeFormat>) => {
			state.timeFormat = action.payload;
		},
		setLanguage: (state, action: PayloadAction<string>) => {
			state.language = action.payload;
		},
		setStarPromptOpen: (state, action: PayloadAction<boolean>) => {
			state.starPromptOpen = action.payload;
		},
		setChartType: (state, action: PayloadAction<ChartType>) => {
			state.chartType = action.payload;
		},
		setDashboardHiddenCards: (state, action: PayloadAction<DashboardCardKey[]>) => {
			state.dashboardHiddenCards = action.payload;
		},
		setDashboardCardOrder: (state, action: PayloadAction<DashboardCardKey[]>) => {
			state.dashboardCardOrder = action.payload;
		},
		setDashboardUptimeOrder: (state, action: PayloadAction<SortOrder>) => {
			state.dashboardUptimeOrder = action.payload;
		},
		toggleMonitorGroup: (
			state,
			action: PayloadAction<{ table: TableName; key: string }>
		) => {
			const { table, key } = action.payload;
			const openKeys = state.openMonitorGroups[table] ?? [];
			if (openKeys.includes(key)) {
				state.openMonitorGroups[table] = openKeys.filter((openKey) => openKey !== key);
				return;
			}
			state.openMonitorGroups[table] = [...openKeys, key];
		},
	},
});

export type { UIState, ThemeMode, ChartType, TableName };
export default uiSlice.reducer;
export const {
	setRowsPerPage,
	setTableSort,
	toggleSidebar,
	setCollapsed,
	setMode,
	setShowURL,
	setTimezone,
	setTimeFormat,
	setDistributedUptimeEnabled,
	setLanguage,
	setStarPromptOpen,
	setChartType,
	setDashboardHiddenCards,
	setDashboardCardOrder,
	setDashboardUptimeOrder,
	toggleMonitorGroup,
} = uiSlice.actions;
