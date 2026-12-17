import Stack from "@mui/material/Stack";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import {
	Table,
	Pagination,
	StatusLabel,
	StrategyBadge,
	ColoredLabel,
	Icon,
} from "@/Components/design-elements";
import { LAYOUT, SPACING } from "@/Utils/Theme/constants";
import { getNextMonitorSort } from "@/Utils/MonitorUtils";
import { HistogramPageSpeed } from "@/Components/monitors";
import { ArrowDown, ArrowUp } from "lucide-react";
import type { Header } from "@/Components/design-elements/Table";
import { MonitorActionsMenu } from "@/Components/monitors/MonitorActionsMenu";

import { useTranslation } from "react-i18next";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useTheme } from "@mui/material/styles";
import { useNavigate } from "react-router-dom";

import type { Monitor, MonitorWithChecks } from "@/Types/Monitor";
import type { Tag } from "@/Types/Tag";
import type { Group } from "@/Types/Group";
import type { SortOrder } from "@/Types/Query";

export const PageSpeedMonitorsTable = ({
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
}: {
	monitors: MonitorWithChecks[];
	tags: Tag[];
	groups: Group[];
	refetch: () => void;
	setSelectedMonitor: (monitor: Monitor) => void;
	sortField: string;
	sortOrder: SortOrder;
	setSort: (field: string, order: SortOrder) => void;
	count: number;
	page: number;
	setPage: (page: number) => void;
	rowsPerPage: number;
	setRowsPerPage: (rowsPerPage: number) => void;
}) => {
	const { t } = useTranslation();
	const theme = useTheme();
	const isSmall = useMediaQuery(theme.breakpoints.down("md"));
	const navigate = useNavigate();

	const handlePageChange = (
		_e: React.MouseEvent<HTMLButtonElement> | null,
		newPage: number
	) => {
		setPage(newPage);
	};

	const handleRowsPerPageChange = (
		e: React.ChangeEvent<HTMLTextAreaElement | HTMLInputElement>
	) => {
		const value = Number(e.target.value);
		setPage(0);
		setRowsPerPage(value);
	};

	const handleSort = (e: any, field: string) => {
		e.preventDefault();
		e.stopPropagation();
		const nextSort = getNextMonitorSort(field, sortField, sortOrder);
		setSort(nextSort.field, nextSort.order);
	};

	const getHeaders = () => {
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
				id: "name",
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
					return (
						<Stack
							direction="row"
							alignItems="center"
							gap={LAYOUT.XS}
						>
							<Typography>{row.name}</Typography>
							<StrategyBadge
								strategy={row.strategy}
								variant="caption"
							/>
						</Stack>
					);
				},
			},
			{
				id: "status",
				content: (
					<Stack
						gap={theme.spacing(LAYOUT.XS)}
						direction={"row"}
						justifyContent={"center"}
						alignItems={"center"}
						onClick={(e) => handleSort(e, "status")}
						sx={{ cursor: "pointer" }}
					>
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
				content: t("pages.pageSpeed.table.headers.pageSpeedScore"),
				render: (row) => {
					return (
						<Stack alignItems={"center"}>
							<HistogramPageSpeed
								checks={row.recentChecks}
								status={row.status}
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
							{row.tags.map((tagId) => {
								const fullTag = tags.find((tag) => tag.id === tagId);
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
				id: "actions",
				content: t("common.table.headers.actions"),
				render: (row) => {
					return (
						<MonitorActionsMenu
							monitor={row}
							groups={groups}
							configurePath={`/pagespeed/configure/${row.id}`}
							refetch={refetch}
							onDelete={setSelectedMonitor}
						/>
					);
				},
			},
		];
		return headers;
	};

	let headers = getHeaders();

	if (isSmall) {
		headers = headers.filter((h) => h.id !== "histogram");
	}
	return (
		<Box>
			<Table
				headers={headers}
				data={monitors}
				onRowClick={(row) => {
					navigate(`/pagespeed/${row.id}`);
				}}
				sortedColumnId={sortField || undefined}
				sortDirection={sortOrder}
			/>
			<Pagination
				component="div"
				count={count}
				page={page}
				rowsPerPage={rowsPerPage}
				onPageChange={handlePageChange}
				onRowsPerPageChange={handleRowsPerPageChange}
				itemsOnPage={monitors.length}
			/>
		</Box>
	);
};
