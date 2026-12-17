import Stack from "@mui/material/Stack";
import { Tooltip } from "@/Components/design-elements";
import Typography from "@mui/material/Typography";
import { formatMs } from "@/Utils/TimeUtils";
import type { CheckSnapshot } from "@/Types/Check";
import { useTheme } from "@mui/material/styles";
import { useTranslation } from "react-i18next";
import { useFormatDate } from "@/Hooks/useFormatDate";
import { LAYOUT } from "@/Utils/Theme/constants";

export const HeatmapResponseTimeTooltip = ({
	children,
	check,
	anchorEl,
}: {
	children: React.ReactElement;
	check: CheckSnapshot | null;
	anchorEl: HTMLElement | null;
}) => {
	const { t } = useTranslation();
	const theme = useTheme();
	const formatDate = useFormatDate();

	const getColor = (status: boolean) => {
		if (status === true) return theme.palette.signal.success.mark;
		if (status === false) return theme.palette.signal.error.mark;
	};

	return (
		<Tooltip
			slotProps={{
				popper: { anchorEl },
				tooltip: {
					sx: {
						backgroundColor: "transparent",
						color: "inherit",
						boxShadow: "none",
					},
				},
			}}
			title={
				check && (
					<Stack
						bgcolor={theme.palette.secondary.main}
						border={`1px solid ${theme.palette.divider}`}
						borderRadius={theme.shape.borderRadius}
						p={theme.spacing(LAYOUT.XS)}
					>
						<Typography>{formatDate(check?.createdAt, "dateTime")}</Typography>
						<Typography>
							{t("common.labels.responseTime")}:{" "}
							{check?.responseTime ? formatMs(check.responseTime) : "N/A"}
						</Typography>
						<Typography textTransform={"capitalize"}>
							Status:{" "}
							<span style={{ color: getColor(check?.status) }}>
								{check?.status === true
									? t("pages.common.monitors.status.up")
									: t("pages.common.monitors.status.down")}
							</span>
						</Typography>
					</Stack>
				)
			}
		>
			{children}
		</Tooltip>
	);
};
