import Stack from "@mui/material/Stack";
import { useTheme } from "@mui/material/styles";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { ConfigBox, Table, TextLink, ValueLabel } from "@/Components/design-elements";
import type { Header } from "@/Components/design-elements";
import { useGet } from "@/Hooks/UseApi";
import { getTimeToNextWindow } from "@/Utils/maintenanceWindow";
import type { MaintenanceWindow } from "@/Types/MaintenanceWindow";
import { formatDuration } from "@/Utils/TimeUtils";
import { LAYOUT } from "@/Utils/Theme/constants";

interface MaintenanceWindowsPanelProps {
	monitorId: string;
}

export const MaintenanceWindowsPanel = ({ monitorId }: MaintenanceWindowsPanelProps) => {
	const theme = useTheme();
	const { t } = useTranslation();
	const navigate = useNavigate();

	const { data: maintenanceWindows } = useGet<MaintenanceWindow[]>(
		`/maintenance-window/monitor/${monitorId}`
	);

	const headers: Header<MaintenanceWindow>[] = [
		{
			id: "name",
			content: t("common.table.headers.name"),
			render: (row) => row.name,
		},
		{
			id: "status",
			content: t("common.table.headers.status"),
			render: (row) => (
				<ValueLabel
					value={row.active ? "positive" : "neutral"}
					text={row.active ? t("common.labels.active") : t("common.labels.paused")}
				/>
			),
		},
		{
			id: "nextWindow",
			content: t("pages.maintenanceWindow.table.headers.nextWindow"),
			render: (row) => getTimeToNextWindow(row.start, row.end, row.repeat),
		},
		{
			id: "repeat",
			content: t("pages.maintenanceWindow.table.headers.repeat"),
			render: (row) =>
				row.repeat === 0 ? t("common.labels.na") : formatDuration(row.repeat),
		},
	];

	return (
		<ConfigBox
			title={t("pages.createMonitor.form.maintenanceWindows.title")}
			subtitle={t("pages.createMonitor.form.maintenanceWindows.description")}
			rightContent={
				<Stack gap={theme.spacing(LAYOUT.MD)}>
					<Table
						headers={headers}
						data={maintenanceWindows ?? []}
						onRowClick={(row) => navigate(`/maintenance/create/${row.id}`)}
						emptyViewText={t("pages.createMonitor.form.maintenanceWindows.empty")}
					/>
					<TextLink
						text={t("pages.createMonitor.form.maintenanceWindows.createHint")}
						linkText={t("pages.maintenanceWindow.fallback.actionButton")}
						href="/maintenance/create"
					/>
				</Stack>
			}
		/>
	);
};
