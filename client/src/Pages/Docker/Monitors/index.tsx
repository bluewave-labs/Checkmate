import { MonitorListPage } from "@/Components/monitors";
import { DockerMonitorsTable } from "@/Pages/Docker/Monitors/Components/DockerMonitorsTable";
import { useMonitorListController } from "@/Hooks/useMonitorListController";

const DockerMonitorsPage = () => {
	const c = useMonitorListController({
		types: ["docker"],
		checksLimit: 25,
		refreshInterval: 5000,
		rowsPerPageTable: "docker",
		rowsPerPageDefault: 10,
	});

	return (
		<MonitorListPage
			headerKey="docker"
			page="docker"
			actionLink="/docker/create"
			controller={c}
			bulkActions
			showTypeFilter={false}
			summaryProps={{ showBreached: true }}
			renderTable={(monitorList) => (
				<DockerMonitorsTable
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

export default DockerMonitorsPage;
