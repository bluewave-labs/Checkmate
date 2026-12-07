import Icon from "./Icon";
import { HelpCircle, FileText, Code } from "lucide-react";
import Box from "@mui/material/Box";
import { Tooltip } from "./Tooltip";
import { PulseDot } from "@/Components/design-elements/PulseDot";

import {
	HEADER_LINK_WIDTH,
	INPUT_BASE_HEIGHT,
	LAYOUT,
	SPACING,
} from "@/Utils/Theme/constants";
import { formatVersion } from "@/Utils/FormatUtils";
import type { ReactNode } from "react";
import { useAppVersion } from "@/Hooks/useAppVersion";
import { useTranslation } from "react-i18next";
import { useTheme } from "@mui/material/styles";
import { typographyLevels } from "@/Utils/Theme/Palette";
import { Notifications } from "@/Components/notifications/Notifications";

const EXTERNAL_LINKS = {
	support: "https://discord.com/invite/NAb6H3UTjK",
	docs: "https://checkmate.so/docs",
	changelog: "https://checkmate.so/changelog",
};

export const HeaderActions = () => {
	const theme = useTheme();
	const { t } = useTranslation();
	const { versionInfo } = useAppVersion();
	const showUpdate = Boolean(versionInfo?.updateAvailable && versionInfo.latest);
	const latestLabel = versionInfo?.latest && formatVersion(versionInfo.latest);

	const linkItems: { key: keyof typeof EXTERNAL_LINKS; icon: ReactNode }[] = [
		{
			key: "support",
			icon: <Icon icon={HelpCircle} />,
		},
		{
			key: "docs",
			icon: <Icon icon={FileText} />,
		},
		{
			key: "changelog",
			icon: <Icon icon={Code} />,
		},
	];
	return (
		<Box
			display="inline-flex"
			border={`1px solid ${theme.palette.divider}`}
			borderRadius={theme.shape.borderRadius}
			bgcolor={theme.palette.background.paper}
			alignItems={"center"}
			overflow={"hidden"}
			flexShrink={0}
		>
			<Notifications />
			{showUpdate && (
				<Tooltip title={t("components.pageHeader.update.tooltip")}>
					<Box
						component="a"
						href={EXTERNAL_LINKS.changelog}
						target="_blank"
						rel="noopener noreferrer"
						display="inline-flex"
						alignItems="center"
						height={INPUT_BASE_HEIGHT}
						gap={theme.spacing(SPACING.SM)}
						pl={theme.spacing(SPACING.XXL)}
						pr={theme.spacing(LAYOUT.XS_PLUS)}
						borderRight={`1px solid ${theme.palette.divider}`}
						color={theme.palette.text.primary}
						fontSize={typographyLevels.base}
						sx={{
							textDecoration: "none",
							whiteSpace: "nowrap",
							"&:hover": {
								backgroundColor: theme.palette.action.hover,
							},
						}}
					>
						<PulseDot
							color={theme.palette.success.main}
							size={9}
						/>
						{t("components.pageHeader.update.available", {
							version: latestLabel,
						})}
					</Box>
				</Tooltip>
			)}
			{linkItems.map((item, idx) => (
				<Tooltip
					key={item.key}
					title={t(`components.pageHeader.links.${item.key}`)}
				>
					<Box
						component="a"
						href={EXTERNAL_LINKS[item.key]}
						target="_blank"
						rel="noopener noreferrer"
						alignItems={"center"}
						justifyContent="center"
						display="inline-flex"
						width={HEADER_LINK_WIDTH}
						height={INPUT_BASE_HEIGHT}
						color={theme.palette.text.secondary}
						borderRight={
							idx < linkItems.length - 1 ? `1px solid ${theme.palette.divider}` : "none"
						}
						sx={{
							"&:hover": {
								backgroundColor: theme.palette.action.hover,
								color: theme.palette.text.primary,
							},
						}}
					>
						{item.icon}
					</Box>
				</Tooltip>
			))}
		</Box>
	);
};
