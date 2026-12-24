import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import type { ResponsiveStyleValue } from "@mui/system";
import type { CheckSnapshot } from "@/Types/Check";
import { HeatmapResponseTimeTooltip } from "./HeatmapResponseTimeTooltip";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { MAX_RECENT_CHECKS } from "@/Types/Monitor";
import { computeBarHeights } from "@/Utils/DataUtils";
import { formatMs } from "@/Utils/TimeUtils";
import { SPACING, LAYOUT } from "@/Utils/Theme/constants";

interface HistogramResponseTimeProps {
	checks: CheckSnapshot[];
	height?: ResponsiveStyleValue<number | string>;
	gap?: ResponsiveStyleValue<number | string>;
	showStats?: boolean;
	statsPosition?: "left" | "right";
}

interface ResponseTimeStats {
	max: string | null;
	avg: string | null;
}

const DEFAULT_HEIGHT = 50;
const CHART_MIN_WIDTH = 100;

const calculateResponseTimeStats = (checks: CheckSnapshot[]): ResponseTimeStats => {
	if (!Array.isArray(checks) || checks.length === 0) {
		return { max: null, avg: null };
	}

	const validChecks = checks.filter((check) => check.responseTime != null);
	if (validChecks.length === 0) {
		return { max: null, avg: null };
	}

	const responseTimes = validChecks.map((check) => check.responseTime);
	const max = formatMs(Math.max(...responseTimes));
	const avg = formatMs(
		responseTimes.reduce((sum, time) => sum + time, 0) / responseTimes.length
	);

	return { max, avg };
};

export const HistogramResponseTime = ({
	checks,
	height = DEFAULT_HEIGHT,
	gap,
	showStats = true,
	statsPosition = "right",
}: HistogramResponseTimeProps) => {
	const theme = useTheme();
	const { t } = useTranslation();
	const [hoveredCheck, setHoveredCheck] = useState<CheckSnapshot | null>(null);
	const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);

	const stats = useMemo(() => calculateResponseTimeStats(checks), [checks]);
	const barHeights = useMemo(() => computeBarHeights(checks), [checks]);
	if (!Array.isArray(checks) || checks.length === 0) return null;

	const data =
		checks.length !== MAX_RECENT_CHECKS
			? [
					...checks,
					...Array(MAX_RECENT_CHECKS - checks.length).fill({ status: "placeholder" }),
				]
			: checks;

	const chartHeight = typeof height === "number" ? `${height}px` : height;
	const gridGap = gap ?? theme.spacing(SPACING.XS);

	const statsContent = showStats && (stats.max !== null || stats.avg !== null) && (
		<Stack
			justifyContent="center"
			alignItems={statsPosition === "left" ? "flex-end" : "flex-start"}
			width={110}
			pr={statsPosition === "left" ? theme.spacing(LAYOUT.MD) : 0}
			pl={statsPosition === "right" ? theme.spacing(LAYOUT.MD) : 0}
		>
			<Typography
				variant="body2"
				noWrap
			>
				{t("common.charts.histogram.avg", { value: stats.avg })}
			</Typography>
			<Typography
				variant="body2"
				noWrap
			>
				{t("common.charts.histogram.max", { value: stats.max })}
			</Typography>
		</Stack>
	);

	return (
		<Stack
			direction={statsPosition === "left" ? "row-reverse" : "row"}
			alignItems="center"
			flexWrap="wrap"
			width={"100%"}
		>
			<Box
				flex={1}
				minWidth={CHART_MIN_WIDTH}
			>
				<HeatmapResponseTimeTooltip
					check={hoveredCheck}
					anchorEl={anchorEl}
				>
					<Box
						width={"100%"}
						display={"grid"}
						gap={gridGap}
						height={chartHeight}
						sx={{
							gridTemplateColumns: `repeat(${MAX_RECENT_CHECKS}, 1fr)`,
							alignItems: "end",
						}}
					>
						{data.map((check, index) => {
							const isPlaceholder = (check as any).status === "placeholder";
							const heightPct = `${barHeights[index] ?? 0}%`;
							const barColor =
								check.status === true
									? theme.palette.signal.success.mark
									: theme.palette.signal.error.mark;
							return (
								<Box
									key={index}
									width={"100%"}
									height={"100%"}
									borderRadius={theme.shape.borderRadius}
									bgcolor={theme.palette.action.hover}
									onMouseEnter={(e: React.MouseEvent<HTMLElement>) => {
										setHoveredCheck(isPlaceholder ? null : check);
										setAnchorEl(e.currentTarget);
									}}
									sx={{
										position: "relative",
										overflow: "hidden",
									}}
								>
									<Box
										width={"100%"}
										height={isPlaceholder ? 0 : heightPct}
										bgcolor={barColor}
										sx={{
											position: "absolute",
											bottom: 0,
											left: 0,
											transition: "height 500ms cubic-bezier(0.4, 0, 0.2, 1)",
										}}
									/>
								</Box>
							);
						})}
					</Box>
				</HeatmapResponseTimeTooltip>
			</Box>
			{statsContent}
		</Stack>
	);
};
