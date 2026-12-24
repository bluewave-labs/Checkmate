import Stack from "@mui/material/Stack";
import { MonitorGroupCard } from "@/Components/monitors/MonitorGroupCard";

import { Collapse, useTheme } from "@mui/material";
import type { MonitorGroupSummary } from "@/Types/Monitor";
import { useMonitorGroupList } from "@/Hooks/useMonitorGroupList";
import type {
	MonitorListController,
	MonitorList,
} from "@/Hooks/useMonitorListController";
import { LAYOUT } from "@/Utils/Theme/constants";
import type { ReactNode } from "react";
import { useDispatch, useSelector } from "react-redux";
import { toggleMonitorGroup } from "@/Features/UI/uiSlice";
import type { RootState } from "@/store";

const UNGROUPED_KEY = "";
const NO_OPEN_GROUPS: string[] = [];

const toSectionKey = (summary: MonitorGroupSummary) => summary.groupId ?? UNGROUPED_KEY;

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
	const dispatch = useDispatch();

	const openKeys = useSelector(
		(state: RootState) => state.ui.openMonitorGroups[controller.table] ?? NO_OPEN_GROUPS
	);

	return (
		<Stack gap={theme.spacing(LAYOUT.MD)}>
			{controller.groupSummaries.map((summary) => {
				const key = toSectionKey(summary);
				const open = openKeys.includes(key);
				return (
					<Stack
						key={key}
						gap={theme.spacing(LAYOUT.XS)}
					>
						<MonitorGroupCard
							summary={summary}
							open={open}
							onToggle={() =>
								dispatch(toggleMonitorGroup({ table: controller.table, key }))
							}
						/>
						<Collapse
							in={open}
							timeout="auto"
							unmountOnExit
						>
							<MonitorGroupTable
								controller={controller}
								summary={summary}
								renderTable={renderTable}
							/>
						</Collapse>
					</Stack>
				);
			})}
		</Stack>
	);
};
