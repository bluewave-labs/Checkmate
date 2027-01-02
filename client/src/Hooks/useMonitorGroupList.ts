import { useGet } from "@/Hooks/UseApi";
import {
	toMonitorListUrl,
	type MonitorListController,
	type MonitorList,
} from "@/Hooks/useMonitorListController";
import type { MonitorGroupSummary, MonitorsWithChecksResponse } from "@/Types/Monitor";
import { useEffect, useRef, useState } from "react";

const UNGROUPED_FILTER = "";
const MIN_REFRESH_INTERVAL_MS = 30000;

const toCountsKey = (summary: MonitorGroupSummary) =>
	[
		summary.totalMonitors,
		summary.upMonitors,
		summary.downMonitors,
		summary.pausedMonitors,
		summary.initializingMonitors,
		summary.maintenanceMonitors,
		summary.breachedMonitors,
	].join(":");

export const useMonitorGroupList = (
	controller: MonitorListController,
	summary: MonitorGroupSummary
): MonitorList => {
	const { listQuery, selectedRows, setSelectedRows, rememberMonitors, refetch } =
		controller;
	const [page, setPage] = useState(0);

	useEffect(() => {
		setPage(0);
	}, [listQuery]);

	const url = toMonitorListUrl(listQuery, page, summary.groupId ?? UNGROUPED_FILTER);
	const {
		data,
		isLoading,
		refetch: refetchRows,
	} = useGet<MonitorsWithChecksResponse>(
		url,
		{},
		{
			refreshInterval: Math.max(listQuery.refreshInterval, MIN_REFRESH_INTERVAL_MS),
			keepPreviousData: true,
		}
	);

	const countsKey = toCountsKey(summary);
	const loadedCountsKey = useRef(countsKey);
	useEffect(() => {
		if (loadedCountsKey.current === countsKey) return;
		loadedCountsKey.current = countsKey;
		void refetchRows();
	}, [countsKey, refetchRows]);

	// While loading, data still holds the previous query's rows
	useEffect(() => {
		if (!isLoading && data) rememberMonitors(data.monitors);
	}, [isLoading, data, rememberMonitors]);

	const monitors = data?.monitors ?? [];
	const ids = monitors.map((monitor) => monitor.id);
	const onSelectionChange = (selected: string[]) => {
		const selectedElsewhere = selectedRows.filter((id) => !ids.includes(id));
		setSelectedRows([...selectedElsewhere, ...selected]);
	};

	return {
		monitors,
		count: data?.count ?? 0,
		page,
		setPage,
		refetch,
		selectedRows: selectedRows.filter((id) => ids.includes(id)),
		onSelectionChange,
	};
};
