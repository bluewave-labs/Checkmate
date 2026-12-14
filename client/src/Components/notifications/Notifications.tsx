import Icon from "@/Components/design-elements/Icon";
import { Tooltip } from "@/Components/design-elements/Tooltip";
import Box from "@mui/material/Box";
import Badge from "@mui/material/Badge";
import { Bell } from "lucide-react";
import { NotificationPopover } from "@/Components/notifications/NotificationPopover";

import { useTheme } from "@mui/material/styles";
import { useTranslation } from "react-i18next";
import { useEffect, useRef, useState } from "react";
import { useToast } from "@/Hooks/UseToast";
import { useGet } from "@/Hooks/UseApi";
import type { UnseenIncidentCount } from "@/Types/Incident";
import { HEADER_LINK_WIDTH, INPUT_BASE_HEIGHT } from "@/Utils/Theme/constants";
import { typographyLevels } from "@/Utils/Theme/Palette";
import { post } from "@/Utils/ApiClient";
import { logger } from "@/Utils/logger";

const POLL_MS = 5000;
const HIDDEN_POLL_MS = 30000;
const MAX_COUNT = 99;
const BADGE_SIZE = 14;

export const Notifications = () => {
	const { t } = useTranslation();
	const theme = useTheme();
	const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
	const buttonRef = useRef<HTMLButtonElement | null>(null);
	const previousCount = useRef<number | null>(null);
	const { toastInfo } = useToast();

	const { data, refetch } = useGet<UnseenIncidentCount>(
		"/incidents/team/unseen-count",
		undefined,
		{
			refreshInterval: () => {
				if (document.hidden) {
					return HIDDEN_POLL_MS;
				}
				return POLL_MS;
			},
			refreshWhenHidden: true,
		}
	);

	const markSeen = async () => {
		try {
			await post("/auth/user/notifications-seen", {});
			await refetch();
		} catch (error) {
			logger.error(
				"Failed to mark notifications as seen",
				error instanceof Error ? error : undefined
			);
		}
	};

	const count = data?.count;
	const unseenCount = count ?? 0;

	useEffect(() => {
		if (unseenCount === 0) {
			return;
		}
		const appName = t("common.appName");
		const countLabel = unseenCount > MAX_COUNT ? `${MAX_COUNT}+` : unseenCount;
		document.title = `(${countLabel}) ${appName}`;
		return () => {
			document.title = appName;
		};
	}, [unseenCount, t]);

	useEffect(() => {
		if (count === undefined) {
			return;
		}
		const previous = previousCount.current;
		previousCount.current = count;
		if (previous === null || count <= previous || document.hidden) {
			return;
		}
		toastInfo(
			t("components.notifications.incidentUpdates", { count: count - previous }),
			{
				onClick: () => setAnchorEl(buttonRef.current),
				dismissOthers: false,
			}
		);
	}, [count, t, toastInfo]);

	return (
		<>
			<Tooltip title={t("components.notifications.title")}>
				<Box
					component="button"
					ref={buttonRef}
					onClick={(event) => setAnchorEl(event.currentTarget)}
					display="inline-flex"
					alignItems="center"
					justifyContent="center"
					width={HEADER_LINK_WIDTH}
					height={INPUT_BASE_HEIGHT}
					padding={0}
					color={theme.palette.text.secondary}
					bgcolor="transparent"
					borderTop="none"
					borderBottom="none"
					borderLeft="none"
					borderRight={`1px solid ${theme.palette.divider}`}
					sx={{
						cursor: "pointer",
						"&:hover": {
							backgroundColor: theme.palette.action.hover,
							color: theme.palette.text.primary,
						},
					}}
				>
					<Badge
						badgeContent={unseenCount}
						max={MAX_COUNT}
						color="error"
						sx={{
							"& .MuiBadge-badge": {
								height: BADGE_SIZE,
								minWidth: BADGE_SIZE,
								fontSize: typographyLevels.s,
							},
						}}
					>
						<Icon icon={Bell} />
					</Badge>
				</Box>
			</Tooltip>
			<NotificationPopover
				anchorEl={anchorEl}
				onClose={() => setAnchorEl(null)}
				onSeen={markSeen}
			/>
		</>
	);
};
