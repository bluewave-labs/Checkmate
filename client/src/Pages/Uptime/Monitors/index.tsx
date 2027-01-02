import { MonitorListPage } from "@/Components/monitors";
import { MonitorTable } from "@/Pages/Uptime/Monitors/Components/UptimeMonitorsTable";

import { useMonitorListController } from "@/Hooks/useMonitorListController";

const UptimeMonitorsPage = () => {
	const monitorListController = useMonitorListController({
		types: "selectable",
		checksLimit: 25,
		refreshInterval: 5000,
		rowsPerPageTable: "monitors",
		rowsPerPageDefault: 10,
	});

	return (
		<MonitorListPage
			headerKey="uptime"
			page="uptime"
			actionLink="/uptime/create"
			controller={monitorListController}
			bulkActions
			renderTable={(monitorList) => (
				<MonitorTable
					monitors={monitorList.monitors}
					tags={monitorListController.tags || []}
					groups={monitorListController.teamGroups || []}
					refetch={monitorList.refetch}
					setSelectedMonitor={monitorListController.setSelectedMonitor}
					count={monitorList.count}
					page={monitorList.page}
					setPage={monitorList.setPage}
					rowsPerPage={monitorListController.rowsPerPage}
					sortField={monitorListController.sortField}
					sortOrder={monitorListController.sortOrder}
					setSort={monitorListController.setSort}
					setRowsPerPage={monitorListController.handleSetRowsPerPage}
					selectedRows={monitorList.selectedRows}
					onSelectionChange={monitorList.onSelectionChange}
				/>
			)}
		/>
	);
};

export default UptimeMonitorsPage;
