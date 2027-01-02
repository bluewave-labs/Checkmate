import { MonitorListPage } from "@/Components/monitors";
import { InfraMonitorsTable } from "@/Pages/Infrastructure/Monitors/Components/InfraMonitorsTable";

import { useMonitorListController } from "@/Hooks/useMonitorListController";

const InfrastructureMonitors = () => {
	const c = useMonitorListController({
		types: ["hardware"],
		checksLimit: 1,
		refreshInterval: 5000,
		rowsPerPageTable: "infrastructure",
		rowsPerPageDefault: 5,
	});
	return (
		<MonitorListPage
			headerKey="infrastructure"
			page="infrastructure"
			actionLink="/infrastructure/create"
			controller={c}
			bulkActions
			showTypeFilter={false}
			summaryProps={{ showBreached: true }}
			renderTable={(monitorList) => (
				<InfraMonitorsTable
					monitors={monitorList.monitors}
					tags={c.tags || []}
					groups={c.teamGroups || []}
					refetch={monitorList.refetch}
					setSelectedMonitor={c.setSelectedMonitor}
					count={monitorList.count}
					page={monitorList.page}
					setPage={monitorList.setPage}
					rowsPerPage={c.rowsPerPage}
					sortField={c.sortField}
					sortOrder={c.sortOrder}
					setSort={c.setSort}
					setRowsPerPage={c.handleSetRowsPerPage}
					selectedRows={monitorList.selectedRows}
					onSelectionChange={monitorList.onSelectionChange}
				/>
			)}
		/>
	);
};

export default InfrastructureMonitors;
