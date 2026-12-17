import Stack from "@mui/material/Stack";
import Box from "@mui/material/Box";
import {
	Table,
	type Header,
	Pagination,
	StatusLabel,
	ColoredLabel,
	SignalLabel,
	Icon,
} from "@/Components/design-elements";
import { HeatmapResponseTime, HistogramResponseTime } from "@/Components/common";
import { ArrowDown, ArrowUp } from "lucide-react";
import { MonitorActionsMenu } from "@/Components/monitors/MonitorActionsMenu";

import { useTranslation } from "react-i18next";
import { useTheme } from "@mui/material/styles";
import { useNavigate } from "react-router-dom";
import { useSelector } from "react-redux";
import useMediaQuery from "@mui/material/useMediaQuery";

import type { Monitor } from "@/Types/Monitor";
import type { RootState } from "@/Types/state";
import { Checkbox } from "@/Components/inputs";
import type { Tag } from "@/Types/Tag";
import type { Group } from "@/Types/Group";
import type { SortOrder } from "@/Types/Query";
import { SPACING, LAYOUT } from "@/Utils/Theme/constants";
import { getNextMonitorSort, getUptimePercentageColor } from "@/Utils/MonitorUtils";
import { formatPercentage } from "@/Utils/FormatUtils";
import { toSignalKey } from "@/Utils/Theme/Palette";

interface MonitorTableProps {
	monitors: Monitor[];
	tags: Tag[];
	groups: Group[];
	refetch: () => void;
	setSelectedMonitor: (monitor: Monitor | null) => void;
	sortField: string;
	sortOrder: SortOrder;
	setSort: (field: string, order: SortOrder) => void;
	count: number;
	page: number;
	setPage: (page: number) => void;
	rowsPerPage: number;
	setRowsPerPage: (rowsPerPage: number) => void;
	selectedRows?: string[];
	onSelectionChange?: (selected: string[]) => void;
}

export const MonitorTable = ({
	monitors,
	tags,
	groups,
	refetch,
	setSelectedMonitor,
	sortField,
	sortOrder,
	setSort,
	count,
	page,
	setPage,
	rowsPerPage,
	setRowsPerPage,
	selectedRows = [],
	onSelectionChange,
}: MonitorTableProps) => {
	const { t } = useTranslation();
	const theme = useTheme();
	const navigate = useNavigate();
	const chartType = useSelector((state: RootState) => state.ui?.chartType ?? "histogram");
	const isSmall = useMediaQuery(theme.breakpoints.down("md"));

	const selectedSet = new Set(selectedRows);
	const isAllSelected =
		monitors.length > 0 && monitors.every((m) => selectedSet.has(m.id));
	const isSomeSelected = selectedRows.length > 0 && !isAllSelected;

	const handleSelectAll = (checked: boolean) => {
		onSelectionChange?.(checked ? monitors.map((m) => m.id) : []);
	};

	const handleSelectRow = (id: string, checked: boolean) => {
		if (!onSelectionChange) return;
		onSelectionChange(
			checked ? [...selectedRows, id] : selectedRows.filter((rowId) => rowId !== id)
		);
	};

	const isRowSelected = (id: string) => selectedSet.has(id);

	const handleSort = (e: React.MouseEvent, field: string) => {
		e.preventDefault();
		e.stopPropagation();
		const nextSort = getNextMonitorSort(field, sortField, sortOrder);
		setSort(nextSort.field, nextSort.order);
	};

	const getHeaders = (chartType: string) => {
		const renderSortIcon = (isActive: boolean) => (
			<Box
				width={16}
				display="inline-flex"
				justifyContent="center"
			>
				{isActive ? (
					sortOrder === "asc" ? (
						<Icon icon={ArrowUp} />
					) : (
						<Icon icon={ArrowDown} />
					)
				) : null}
			</Box>
		);
		const headers: Header<Monitor>[] = [
			{
				id: "selection",
				content: (
					<Checkbox
						aria-label={t("pages.common.monitors.actions.selectAll")}
						indeterminate={isSomeSelected}
						checked={isAllSelected}
						onChange={(e) => handleSelectAll(e.target.checked)}
					/>
				),
				hideMobileLabel: true,
				render: (row) => (
					<Checkbox
						aria-label={t("pages.common.monitors.actions.selectMonitor", {
							name: row.name,
						})}
						checked={isRowSelected(row.id)}
						onChange={(e) => {
							handleSelectRow(row.id, e.target.checked);
						}}
						onClick={(e) => e.stopPropagation()}
					/>
				),
				onClick: (e) => e?.stopPropagation(),
			},
			{
				id: "name",
				align: "left",
				mobileLabel: t("common.table.headers.name"),
				content: (
					<Stack
						gap={theme.spacing(LAYOUT.XS)}
						direction={"row"}
						alignItems={"center"}
						onClick={(e) => handleSort(e, "name")}
						sx={{ cursor: "pointer" }}
					>
						{t("common.table.headers.name")}
						{renderSortIcon(sortField === "name")}
					</Stack>
				),

				render: (row) => {
					return row?.name;
				},
			},
			{
				id: "status",
				mobileLabel: t("common.table.headers.status"),
				content: (
					<Stack
						gap={theme.spacing(LAYOUT.XS)}
						direction={"row"}
						justifyContent={"center"}
						alignItems={"center"}
						onClick={(e) => handleSort(e, "status")}
						sx={{ cursor: "pointer" }}
					>
						<Box width={theme.spacing(LAYOUT.MD)} />
						{t("common.table.headers.status")}
						{renderSortIcon(sortField === "status")}
					</Stack>
				),
				render: (row) => {
					return <StatusLabel status={row.status} />;
				},
			},
			{
				id: "histogram",
				content: t("pages.uptime.table.headers.responseTime"),
				render: (row) => {
					if (chartType === "histogram") {
						return <HistogramResponseTime checks={row.recentChecks} />;
					} else {
						return <HeatmapResponseTime checks={row.recentChecks} />;
					}
				},
			},
			{
				id: "uptime",
				content: t("pages.uptime.table.headers.uptime"),
				render: (row) => {
					const uptimePercentage = row.uptimePercentage ?? 0;
					const formattedPercentage = formatPercentage(uptimePercentage);
					const paletteKey = getUptimePercentageColor(uptimePercentage);
					return (
						<Stack alignItems={"center"}>
							<SignalLabel
								text={formattedPercentage}
								signal={toSignalKey(paletteKey)}
							/>
						</Stack>
					);
				},
			},
			{
				id: "tags",
				content: t("common.table.headers.tags"),
				render: (row) => {
					if (row.tags.length === 0) return "-";

					return (
						<Stack
							justifyContent={"center"}
							direction={isSmall ? "column" : "row"}
							gap={theme.spacing(SPACING.LG)}
						>
							{row.tags.map((tag) => {
								const fullTag = tags.find((t) => t.id === tag);
								if (!fullTag) return null;
								return (
									<ColoredLabel
										key={fullTag.id}
										text={fullTag.name}
										color={fullTag.color}
									/>
								);
							})}
						</Stack>
					);
				},
			},
			{
				id: "type",
				mobileLabel: t("common.table.headers.type"),
				content: (
					<Stack
						gap={theme.spacing(LAYOUT.XS)}
						direction={"row"}
						justifyContent={"center"}
						alignItems={"center"}
						onClick={(e) => handleSort(e, "type")}
						sx={{ cursor: "pointer" }}
					>
						<Box width={theme.spacing(LAYOUT.MD)} />
						{t("common.table.headers.type")}
						{renderSortIcon(sortField === "type")}
					</Stack>
				),
				render: (row) => {
					return row.type === "http" && row.method
						? `${row.type} (${row.method})`
						: row.type;
				},
			},
			{
				id: "actions",
				content: t("common.table.headers.actions"),
				render: (row) => {
					return (
						<MonitorActionsMenu
							monitor={row}
							groups={groups}
							configurePath={`/uptime/configure/${row.id}`}
							refetch={refetch}
							onDelete={setSelectedMonitor}
						/>
					);
				},
			},
		];
		return headers;
	};

	const headers = getHeaders(chartType);

	return (
		<Box>
			<Table
				headers={headers}
				data={monitors}
				onRowClick={(row) => {
					navigate(`/uptime/${row.id}`);
				}}
				isRowSelected={(row) => isRowSelected(row.id)}
				sortedColumnId={sortField || undefined}
				sortDirection={sortOrder}
			/>
			<Pagination
				component="div"
				count={count}
				page={page}
				rowsPerPage={rowsPerPage}
				onPageChange={(_e, newPage) => setPage(newPage)}
				onRowsPerPageChange={(e) => setRowsPerPage(Number(e.target.value))}
				itemsOnPage={monitors.length}
			/>
		</Box>
	);
};
