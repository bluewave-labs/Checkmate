import { useMonitorGroupList } from "@/Hooks/useMonitorGroupList";
import type {
	MonitorListController,
	MonitorList,
} from "@/Hooks/useMonitorListController";
import type { MonitorGroupSummary } from "@/Types/Monitor";
import { LAYOUT } from "@/Utils/Theme/constants";
import { useTheme } from "@mui/material";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

const UNGROUPED_KEY = "";

const toSectionKey = (summary: MonitorGroupSummary) => summary.group ?? UNGROUPED_KEY;

interface MonitorGroupTableProps {
	controller: MonitorListController;
	summary: MonitorGroupSummary;
	renderTable: (monitorList: MonitorList) => ReactNode;
}

const MonitorGroupTable = ({
	controller,
	summary,
	renderTable,
}: MonitorGroupTableProps) => {
	const monitorList = useMonitorGroupList(controller, summary);
	return <>{renderTable(monitorList)}</>;
};

interface MonitorGroupSectionsProps {
	controller: MonitorListController;
	renderTable: (monitorList: MonitorList) => ReactNode;
}

export const MonitorGroupSections = ({
	controller,
	renderTable,
}: MonitorGroupSectionsProps) => {
	const theme = useTheme();
	const { t } = useTranslation();

	return (
		<Stack gap={theme.spacing(LAYOUT.MD)}>
			{controller.groups.map((summary) => (
				<Stack
					key={toSectionKey(summary)}
					gap={theme.spacing(LAYOUT.XS)}
				>
					<Typography
						variant="h2"
						color={theme.palette.text.primary}
					>
						{summary.group ?? t("pages.common.monitors.groups.ungrouped")}
					</Typography>
					<MonitorGroupTable
						controller={controller}
						summary={summary}
						renderTable={renderTable}
					/>
				</Stack>
			))}
		</Stack>
	);
};
