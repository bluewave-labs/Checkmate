import Stack from "@mui/material/Stack";
import { useTheme } from "@mui/material/styles";
import { LAYOUT } from "@/Utils/Theme/constants";
import { EmptyState } from "./EmptyState";
import { useTranslation } from "react-i18next";

import type { StackProps } from "@mui/material/Stack";

interface BaseFallbackProps extends StackProps {
	children: React.ReactNode;
}

export const BaseFallback = ({ children, ...props }: BaseFallbackProps) => {
	const theme = useTheme();
	return (
		<Stack
			alignItems="center"
			justifyContent="center"
			sx={{ width: "100%", py: theme.spacing(LAYOUT.LG) }}
			{...props}
		>
			{children}
		</Stack>
	);
};

export const ErrorFallback = ({
	title,
	subtitle,
}: {
	title: string;
	subtitle: string;
}) => {
	return (
		<EmptyState
			fullscreen
			title={title}
			description={subtitle}
		/>
	);
};

export const EmptyFallback = ({
	title,
	description,
	showActionButton = true,
	actionButtonText,
	actionLink,
}: {
	title: string;
	description?: string;
	showActionButton?: boolean;
	actionButtonText: string;
	actionLink: string;
}) => {
	return (
		<EmptyState
			fullscreen
			title={title}
			description={description}
			actionText={showActionButton ? actionButtonText : undefined}
			actionTo={showActionButton ? actionLink : undefined}
		/>
	);
};

export const EmptyMonitorFallback = ({
	showActionButton = true,
	title,
	description,
	actionButtonText,
	actionLink,
}: {
	showActionButton?: boolean;
	page: string;
	title: string;
	description?: string;
	actionButtonText: string;
	actionLink: string;
}) => {
	return (
		<EmptyState
			fullscreen
			title={title}
			description={description}
			actionText={showActionButton ? actionButtonText : undefined}
			actionTo={showActionButton ? actionLink : undefined}
		/>
	);
};

export const RenderErrorFallback = () => {
	const { t } = useTranslation();
	return (
		<EmptyState
			fullscreen
			title={t("common.fallback.error.title")}
			description={t("common.fallback.error.description")}
			actionText={t("common.fallback.error.action")}
			onAction={() => window.location.reload()}
		/>
	);
};
