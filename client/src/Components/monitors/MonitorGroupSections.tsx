import Stack from "@mui/material/Stack";
import { MonitorGroupCard } from "@/Components/monitors/MonitorGroupCard";

import { useTheme } from "@mui/material";
import type { MonitorGroupSummary } from "@/Types/Monitor";
import { useMonitorGroupList } from "@/Hooks/useMonitorGroupList";
import type {
	MonitorListController,
	MonitorList,
} from "@/Hooks/useMonitorListController";
import { LAYOUT } from "@/Utils/Theme/constants";
import { useState, type ReactNode } from "react";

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

	const [openKeys, setOpenKeys] = useState<string[]>([]);
	const toggle = (key: string) => {
		if (openKeys.includes(key)) {
			setOpenKeys(openKeys.filter((openKey) => openKey !== key));
			return;
		}
		setOpenKeys([...openKeys, key]);
	};

	return (
		<Stack gap={theme.spacing(LAYOUT.MD)}>
			{controller.groups.map((summary) => {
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
							onToggle={() => toggle(key)}
						/>
						{open && (
							<MonitorGroupTable
								controller={controller}
								summary={summary}
								renderTable={renderTable}
							/>
						)}
					</Stack>
				);
			})}
		</Stack>
	);
};
