import Popover from "@mui/material/Popover";
import Stack from "@mui/material/Stack";
import Box from "@mui/material/Box";
import ListItemButton from "@mui/material/ListItemButton";
import Typography from "@mui/material/Typography";

import { useTheme } from "@mui/material/styles";
import { LAYOUT } from "@/Utils/Theme/constants";
import type { IncidentSummaryItem } from "@/Types/Incident";
import { useGet } from "@/Hooks/UseApi";
import { fontWeights, typographyLevels } from "@/Utils/Theme/Palette";
import { useTranslation } from "react-i18next";
import { useFormatDate } from "@/Hooks/useFormatDate";
import { useNavigate } from "react-router-dom";
import { EmptyState } from "@/Components/design-elements/EmptyState";
import { ValueLabel } from "@/Components/design-elements/StatusLabel";
import { CircularProgress, List } from "@mui/material";
import { ButtonInput } from "@/Components/inputs/Button";
import { useState } from "react";

const LOOKBACK_DAYS = 7;

const NotificationList = ({
	incidents,
	isLoading,
	showRecent,
	onShowRecent,
	onSelect,
}: {
	incidents: IncidentSummaryItem[];
	isLoading: boolean;
	showRecent: boolean;
	onShowRecent: () => void;
	onSelect: (incident: IncidentSummaryItem) => void;
}) => {
	const theme = useTheme();
	const { t } = useTranslation();

	if (isLoading) {
		return (
			<Stack
				alignItems="center"
				py={theme.spacing(LAYOUT.MD)}
			>
				<CircularProgress
					color="primary"
					size={28}
				/>
			</Stack>
		);
	}

	if (incidents.length === 0 && showRecent) {
		return (
			<EmptyState
				compact
				title={t("components.notifications.emptyRecent")}
			/>
		);
	}

	if (incidents.length === 0) {
		return (
			<Stack
				alignItems="center"
				pb={theme.spacing(LAYOUT.SM)}
			>
				<EmptyState
					compact
					title={t("components.notifications.empty")}
				/>
				<ButtonInput
					variant="text"
					onClick={onShowRecent}
				>
					{t("components.notifications.showRecent")}
				</ButtonInput>
			</Stack>
		);
	}

	return (
		<List
			disablePadding
			sx={{
				display: "grid",
				gridTemplateColumns: {
					xs: "max-content minmax(0, 1fr)",
					md: "max-content minmax(0, 1fr) max-content",
				},
			}}
		>
			{incidents.map((incident) => (
				<NotificationRow
					key={incident.id}
					incident={incident}
					onClick={() => onSelect(incident)}
				/>
			))}
		</List>
	);
};

const latestActivity = (incident: IncidentSummaryItem) => {
	return incident.endTime ?? incident.startTime;
};

const sortByLatestActivity = (incidents: IncidentSummaryItem[]) => {
	return [...incidents].sort((a, b) =>
		latestActivity(b).localeCompare(latestActivity(a))
	);
};

const NotificationRow = ({
	incident,
	onClick,
}: {
	incident: IncidentSummaryItem;
	onClick: () => void;
}) => {
	const theme = useTheme();
	const { t } = useTranslation();
	const formatDate = useFormatDate();
	const labelKey = incident.status ? "common.labels.active" : "common.labels.resolved";

	return (
		<ListItemButton
			onClick={onClick}
			sx={{
				display: "grid",
				gridColumn: "1 / -1",
				gridTemplateColumns: "subgrid",
				alignItems: "center",
				columnGap: theme.spacing(LAYOUT.SM),
				rowGap: theme.spacing(LAYOUT.XXS),
			}}
		>
			<Typography
				variant="body1"
				color={theme.palette.text.secondary}
				whiteSpace="nowrap"
				gridColumn={1}
				gridRow={1}
				sx={{ fontVariantNumeric: "tabular-nums" }}
			>
				{formatDate(latestActivity(incident), "dateTimeShort")}
			</Typography>
			<Typography
				variant="body1"
				fontWeight={fontWeights.medium}
				noWrap
				minWidth={0}
				gridColumn={2}
				gridRow={1}
			>
				{incident.monitorName ?? t("common.labels.na")}
			</Typography>
			<Box
				gridColumn={{ xs: "1 / -1", md: 3 }}
				gridRow={{ xs: 2, md: 1 }}
			>
				<ValueLabel
					value={incident.status ? "negative" : "positive"}
					text={t(labelKey)}
				/>
			</Box>
		</ListItemButton>
	);
};

const NotificationContent = ({
	onClose,
	onSeen,
}: {
	onClose: () => void;
	onSeen: () => void;
}) => {
	const navigate = useNavigate();
	const [showRecent, setShowRecent] = useState(false);
	const query = showRecent ? `?days=${LOOKBACK_DAYS}` : "";

	const { data, isValidating } = useGet<IncidentSummaryItem[]>(
		`/incidents/team/unseen${query}`,
		undefined,
		{
			revalidateOnFocus: false,
			revalidateOnReconnect: false,
			dedupingInterval: 0,
			onSuccess: (response) => {
				if (!showRecent && response.data.length > 0) {
					onSeen();
				}
			},
		}
	);
	const incidents = sortByLatestActivity(data ?? []);

	return (
		<NotificationList
			incidents={incidents}
			isLoading={isValidating}
			showRecent={showRecent}
			onShowRecent={() => setShowRecent(true)}
			onSelect={(incident) => {
				navigate(`/incidents/${incident.monitorId}`);
				onClose();
			}}
		/>
	);
};

const POPOVER_MIN_WIDTH = 320;
const POPOVER_MAX_HEIGHT = 480;

export const NotificationPopover = ({
	anchorEl,
	onClose,
	onSeen,
}: {
	anchorEl: HTMLElement | null;
	onClose: () => void;
	onSeen: () => void;
}) => {
	const theme = useTheme();
	const { t } = useTranslation();

	return (
		<Popover
			open={Boolean(anchorEl)}
			anchorEl={anchorEl}
			onClose={onClose}
			anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
			transformOrigin={{ vertical: "top", horizontal: "right" }}
			slotProps={{
				paper: {
					sx: {
						minWidth: `min(${POPOVER_MIN_WIDTH}px, calc(100% - 32px))`,
						maxHeight: `min(${POPOVER_MAX_HEIGHT}px, calc(100% - 32px))`,
					},
				},
			}}
		>
			<Typography
				position="sticky"
				top={0}
				zIndex={1}
				px={theme.spacing(LAYOUT.MD)}
				py={theme.spacing(LAYOUT.SM)}
				fontSize={typographyLevels.l}
				fontWeight={fontWeights.medium}
				bgcolor={theme.palette.background.paper}
				borderBottom={`1px solid ${theme.palette.divider}`}
			>
				{t("components.notifications.title")}
			</Typography>
			<NotificationContent
				onClose={onClose}
				onSeen={onSeen}
			/>
		</Popover>
	);
};
