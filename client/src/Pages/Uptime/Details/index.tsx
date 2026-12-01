import { BasePage, Icon } from "@/Components/design-elements";
import { HeaderTimeRange, RangeExceedsRetentionNotice } from "@/Components/common";
import Stack from "@mui/material/Stack";
import {
	HistogramStatus,
	RadialAvgResponse,
	HistogramDetails,
	HeaderMonitorControls,
	HeaderGeoTabs,
	GeoChecksMap,
} from "@/Components/monitors";
import { TrendingUp, AlertTriangle } from "lucide-react";
import { ChecksTable } from "@/Pages/Uptime/Details/Components/ChecksTable";
import { GeoChecksTable } from "@/Pages/Uptime/Details/Components/GeoChecksTable";
import { HeartbeatUrlPanel } from "@/Pages/Uptime/Details/Components/HeartbeatUrlPanel";
import { MonitorStatBoxes } from "@/Components/monitors";

import { useTheme } from "@mui/material/styles";
import { useIsAdmin } from "@/Hooks/useIsAdmin";
import { useState, useMemo } from "react";
import { useParams } from "react-router-dom";
import { useGet } from "@/Hooks/UseApi";
import { type MonitorDetailsResponse, supportsGeoCheck } from "@/Types/Monitor";
import type { ChecksResponse, GroupedCheck } from "@/Types/Check";
import type {
	GeoChecksResult,
	FlatGeoChecksResponse,
	GeoContinent,
} from "@/Types/GeoCheck";
import { t } from "i18next";
import { Typography } from "@mui/material";
import { DateRangesWithLongRanges, isLongDateRange, type DateRange } from "@/Types/Query";
import { useFormatDate } from "@/Hooks/useFormatDate";
import { getUptimePercentageColor } from "@/Utils/MonitorUtils";
import { LAYOUT } from "@/Utils/Theme/constants";

const sumTotalChecks = (checks: GroupedCheck[] = []) =>
	checks.reduce((acc, check) => acc + (check.totalChecks || 0), 0);

interface CertificateResponse {
	certificateDate: string;
}

interface DomainResponse {
	domain: string;
	expiryDate: string;
}

const UptimeDetailsPage = () => {
	const theme = useTheme();
	const isAdmin = useIsAdmin();
	const formatDate = useFormatDate();
	const { monitorId } = useParams<{ monitorId: string }>();
	const [page, setPage] = useState<number>(0);
	const [rowsPerPage, setRowsPerPage] = useState<number>(5);
	const [geoPage, setGeoPage] = useState<number>(0);
	const [geoRowsPerPage, setGeoRowsPerPage] = useState<number>(5);
	const [dateRange, setDateRange] = useState<DateRange>("recent");
	const [selectedLocation, setSelectedLocation] = useState<GeoContinent>("NA");

	const monitorDetailsUrl = useMemo(() => {
		if (!monitorId) {
			return null;
		}
		const params = new URLSearchParams();
		params.append("dateRange", dateRange);
		return `/monitors/uptime/details/${monitorId}?${params.toString()}`;
	}, [monitorId, dateRange]);

	const {
		data: monitorDetailsData,
		isLoading: monitorIsLoading,
		refetch: refetchMonitor,
	} = useGet<MonitorDetailsResponse>(
		monitorDetailsUrl,
		{},
		{ refreshInterval: 10000, keepPreviousData: true, revalidateOnFocus: false }
	);

	const monitorData = monitorDetailsData?.monitorData;

	const monitor = monitorData?.monitor;
	const monitorStats = monitorDetailsData?.monitorStats ?? null;

	// Certificate fetch - only for HTTP monitors
	const certificateUrl = useMemo(() => {
		if (!monitorId || monitor?.type !== "http") {
			return null;
		}
		return `/monitors/certificate/${monitorId}`;
	}, [monitorId, monitor?.type]);

	const { data: certificateData } = useGet<CertificateResponse>(
		certificateUrl,
		{},
		{ revalidateOnFocus: false }
	);

	const certificateExpiry = useMemo(() => {
		return formatDate(certificateData?.certificateDate, "date");
	}, [certificateData, formatDate]);

	// Domain expiry fetch - only for HTTP monitors
	const domainUrl = useMemo(() => {
		if (!monitorId || monitor?.type !== "http") {
			return null;
		}
		return `/monitors/domain/${monitorId}`;
	}, [monitorId, monitor?.type]);

	const { data: domainData } = useGet<DomainResponse>(
		domainUrl,
		{},
		{ revalidateOnFocus: false }
	);

	const domainExpiry = useMemo(() => {
		return formatDate(domainData?.expiryDate, "date");
	}, [domainData, formatDate]);

	const checksUrl = useMemo(() => {
		if (!monitorId || !monitor?.type) {
			return null;
		}

		const params = new URLSearchParams();
		params.append("type", monitor.type);
		params.append("sortOrder", "desc");
		params.append("dateRange", dateRange);
		params.append("page", String(page));
		params.append("rowsPerPage", String(rowsPerPage));
		return `/checks/${monitorId}?${params.toString()}`;
	}, [monitorId, monitor?.type, dateRange, page, rowsPerPage]);

	const { data: checksData, isLoading: checksIsLoading } = useGet<ChecksResponse>(
		checksUrl,
		{},
		{ keepPreviousData: true, revalidateOnFocus: false }
	);

	const geoChecksUrl = useMemo(() => {
		if (!monitorId || !supportsGeoCheck(monitor?.type) || !monitor?.geoCheckEnabled) {
			return null;
		}
		if (isLongDateRange(dateRange)) {
			return null;
		}
		const params = new URLSearchParams();
		params.append("dateRange", dateRange);
		params.append("continent", selectedLocation);
		return `/monitors/${monitorId}/geo-checks?${params.toString()}`;
	}, [monitorId, monitor?.type, monitor?.geoCheckEnabled, dateRange, selectedLocation]);

	const { data: geoGroupedData } = useGet<GeoChecksResult>(
		geoChecksUrl,
		{},
		{ keepPreviousData: true, revalidateOnFocus: false }
	);

	const geoGroupedChecks = geoGroupedData?.groupedGeoChecks ?? [];

	// Fetch paginated geo checks for the table
	const geoChecksTableUrl = useMemo(() => {
		if (!monitorId || !supportsGeoCheck(monitor?.type) || !monitor?.geoCheckEnabled) {
			return null;
		}
		if (isLongDateRange(dateRange)) {
			return null;
		}
		const params = new URLSearchParams();
		params.append("sortOrder", "desc");
		params.append("dateRange", dateRange);
		params.append("page", String(geoPage));
		params.append("rowsPerPage", String(geoRowsPerPage));
		return `/geo-checks/${monitorId}?${params.toString()}`;
	}, [
		monitorId,
		monitor?.type,
		monitor?.geoCheckEnabled,
		dateRange,
		geoPage,
		geoRowsPerPage,
	]);

	const { data: geoChecksTableData } = useGet<FlatGeoChecksResponse>(
		geoChecksTableUrl,
		{},
		{ keepPreviousData: true, revalidateOnFocus: false }
	);

	if (!monitorData) {
		return null;
	}

	if (!monitor) {
		return null;
	}
	const isHeartbeat = monitor.type === "heartbeat";
	const histogramMetric = isHeartbeat ? "checkCount" : "responseTime";

	const upChecks = sumTotalChecks(monitorData.groupedUpChecks);
	const downChecks = sumTotalChecks(monitorData.groupedDownChecks);
	const rangeChecks = upChecks + downChecks;
	const upPercentage = rangeChecks > 0 ? upChecks / rangeChecks : undefined;
	const downPercentage = rangeChecks > 0 ? downChecks / rangeChecks : undefined;
	const percentageColor =
		upPercentage !== undefined
			? theme.palette[getUptimePercentageColor(upPercentage)].main
			: undefined;

	const geoChecksForTable = geoChecksTableData?.geoChecks ?? [];
	const geoChecksCount = geoChecksTableData?.geoChecksCount ?? 0;

	const geoLocations = monitor.geoCheckLocations;

	const checks = checksData?.checks ?? [];
	const checksCount = checksData?.checksCount ?? 0;

	return (
		<BasePage>
			<HeaderMonitorControls
				path="uptime"
				monitor={monitor}
				isAdmin={isAdmin}
				refetch={refetchMonitor}
			/>
			<MonitorStatBoxes
				monitor={monitor}
				monitorStats={monitorStats}
				certificateExpiry={certificateExpiry}
				domainExpiry={domainExpiry}
			/>
			<HeaderTimeRange
				isLoading={monitorIsLoading || checksIsLoading}
				hasDateRange={true}
				dateRange={dateRange}
				setDateRange={setDateRange}
				ranges={DateRangesWithLongRanges}
			/>
			<RangeExceedsRetentionNotice dateRange={dateRange} />

			<Stack
				direction={{ xs: "column", md: "row" }}
				gap={theme.spacing(LAYOUT.MD)}
			>
				<HistogramStatus
					title={t("common.charts.labels.uptime")}
					icon={
						<Icon
							icon={TrendingUp}
							size={20}
						/>
					}
					checks={monitorData?.groupedUpChecks ?? []}
					range={dateRange}
					metric={histogramMetric}
					countColor="success"
					percentage={upPercentage}
					percentageColor={percentageColor}
				/>
				<HistogramStatus
					title={t("common.charts.labels.downtime")}
					icon={
						<Icon
							icon={AlertTriangle}
							size={20}
						/>
					}
					checks={monitorData?.groupedDownChecks ?? []}
					range={dateRange}
					metric={histogramMetric}
					countColor="error"
					percentage={downPercentage}
					percentageColor={percentageColor}
				/>
				{!isHeartbeat && (
					<RadialAvgResponse
						avg={monitorStats?.avgResponseTime || 0}
						max={500}
					/>
				)}
			</Stack>
			{/* Heartbeat checks have no response time */}
			{!isHeartbeat && (
				<HistogramDetails
					checks={monitorData.groupedChecks}
					range={dateRange}
				/>
			)}
			{isHeartbeat && isAdmin && monitor.heartbeatSlug && (
				<HeartbeatUrlPanel slug={monitor.heartbeatSlug} />
			)}
			<ChecksTable
				checks={checks}
				count={checksCount}
				page={page}
				setPage={setPage}
				rowsPerPage={rowsPerPage}
				setRowsPerPage={setRowsPerPage}
			/>

			{monitor?.geoCheckEnabled && !isLongDateRange(dateRange) && (
				<>
					<Typography variant="h1">Location breakdown</Typography>
					<HeaderGeoTabs
						geoCheckEnabled={monitor?.geoCheckEnabled ?? false}
						locations={geoLocations}
						selectedLocation={selectedLocation}
						onLocationChange={setSelectedLocation}
					/>
					<HistogramDetails
						checks={geoGroupedChecks}
						range={dateRange}
					/>
					<GeoChecksTable
						geoChecks={geoChecksForTable}
						count={geoChecksCount}
						page={geoPage}
						setPage={setGeoPage}
						rowsPerPage={geoRowsPerPage}
						setRowsPerPage={setGeoRowsPerPage}
					/>
					<GeoChecksMap geoChecks={geoChecksForTable} />
				</>
			)}
		</BasePage>
	);
};

export default UptimeDetailsPage;
