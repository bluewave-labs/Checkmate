import { BaseBox, ProgressBar, SignalLabel } from "@/Components/design-elements";
import type {
	MonitorGroupSummary,
	MonitorsSummary,
	MonitorStatus,
} from "@/Types/Monitor";
import { getStatusSignal } from "@/Utils/MonitorUtils";
import { LAYOUT, SPACING } from "@/Utils/Theme/constants";
import { fontWeights, typographyLevels, type SignalKey } from "@/Utils/Theme/Palette";
import { useTheme } from "@mui/material";
import ButtonBase from "@mui/material/ButtonBase";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useTranslation } from "react-i18next";

const STATUS_COUNTS: {
	status: MonitorStatus;
	key: keyof MonitorsSummary;
	always: boolean;
}[] = [
	{ status: "up", key: "upMonitors", always: true },
	{ status: "down", key: "downMonitors", always: true },
	{ status: "breached", key: "breachedMonitors", always: false },
	{ status: "paused", key: "pausedMonitors", always: true },
	{ status: "initializing", key: "initializingMonitors", always: true },
	{ status: "maintenance", key: "maintenanceMonitors", always: false },
];

const getHeadline = (
	summary: MonitorGroupSummary
): { status: string; signal: SignalKey } => {
	if (summary.downMonitors > 0) return { status: "down", signal: "error" };
	if (summary.breachedMonitors > 0) return { status: "breached", signal: "error" };
	if (summary.initializingMonitors > 0) return { status: "checking", signal: "info" };
	if (summary.maintenanceMonitors > 0)
		return { status: "maintenance", signal: "neutral" };
	if (summary.pausedMonitors === summary.totalMonitors) {
		return { status: "paused", signal: "neutral" };
	}
	if (summary.pausedMonitors > 0) return { status: "partlyPaused", signal: "neutral" };
	return { status: "allUp", signal: "success" };
};

const getHeadlineCount = (summary: MonitorGroupSummary, status: string): number => {
	if (status === "down") return summary.downMonitors;
	if (status === "breached") return summary.breachedMonitors;
	return summary.totalMonitors;
};

interface MonitorGroupCardProps {
	summary: MonitorGroupSummary;
	open: boolean;
	onToggle: () => void;
}

export const MonitorGroupCard = ({ summary, open, onToggle }: MonitorGroupCardProps) => {
	const theme = useTheme();
	const { t } = useTranslation();

	const failureSx = { "&, &:hover": { borderColor: theme.palette.signal.error.border } };
	const headline = getHeadline(summary);
	const hasFailure = headline.signal === "error";

	const shownCounts = STATUS_COUNTS.filter(
		({ key, always }) => always || summary[key] > 0
	);
	const segments = STATUS_COUNTS.map(({ status, key }) => ({
		key: status,
		ratio: summary[key] / summary.totalMonitors,
		color: theme.palette.signal[getStatusSignal(status)].mark,
	}));

	return (
		<ButtonBase
			component="div"
			aria-expanded={open}
			onClick={onToggle}
			sx={{
				display: "block",
				width: "100%",
				textAlign: "left",
				borderRadius: theme.shape.borderRadius,
			}}
		>
			<BaseBox
				interactive
				p={theme.spacing(LAYOUT.MD)}
				sx={hasFailure ? failureSx : undefined}
			>
				<Stack gap={theme.spacing(SPACING.XL)}>
					<Stack
						direction="row"
						alignItems="center"
						justifyContent="space-between"
						gap={theme.spacing(LAYOUT.XS)}
					>
						<Stack
							direction="row"
							alignItems="baseline"
							gap={theme.spacing(LAYOUT.XS)}
						>
							<Typography
								fontSize={typographyLevels.xl}
								fontWeight={fontWeights.semibold}
								color={theme.palette.text.primary}
							>
								{summary.groupName ?? t("pages.common.monitors.groups.ungrouped")}
							</Typography>
							<Typography
								fontSize={typographyLevels.m}
								color={theme.palette.text.secondary}
							>
								{t("pages.common.monitors.groups.monitorCount", {
									count: summary.totalMonitors,
								})}
							</Typography>
						</Stack>
						<SignalLabel
							text={t(`pages.common.monitors.groups.headline.${headline.status}`, {
								count: getHeadlineCount(summary, headline.status),
							})}
							signal={headline.signal}
						/>
					</Stack>
					<ProgressBar segments={segments} />
					<Stack
						direction="row"
						flexWrap="wrap"
						gap={theme.spacing(LAYOUT.MD)}
					>
						{shownCounts.map(({ status, key }) => (
							<Typography
								key={status}
								fontSize={typographyLevels.m}
								color={theme.palette.text.secondary}
							>
								<Typography
									component="span"
									fontSize={typographyLevels.m}
									fontWeight={fontWeights.semibold}
									color={theme.palette.signal[getStatusSignal(status)].text}
								>
									{summary[key]}
								</Typography>{" "}
								{t(`pages.common.monitors.groups.counts.${status}`)}
							</Typography>
						))}
					</Stack>
				</Stack>
			</BaseBox>
		</ButtonBase>
	);
};
