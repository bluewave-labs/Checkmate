import Stack from "@mui/material/Stack";
import Link from "@mui/material/Link";
import { LAYOUT } from "@/Utils/Theme/constants";
import {
	ErrorFallback,
	EmptyFallback,
	EmptyMonitorFallback,
} from "@/Components/design-elements/Fallback";
import { EmptyState } from "@/Components/design-elements/EmptyState";
import { NoticeBanner } from "@/Components/design-elements/NoticeBanner";
import { Breadcrumb } from "@/Components/design-elements/Breadcrumb";
import { PageHeader } from "@/Components/design-elements/PageHeader";
import CircularProgress from "@mui/material/CircularProgress";
import Fade from "@mui/material/Fade";
import { HeaderActions } from "@/Components/design-elements/HeaderActions";

import type { StackProps } from "@mui/material/Stack";
import { useTheme } from "@mui/material/styles";
import { Trans, useTranslation } from "react-i18next";
import { Link as RouterLink } from "react-router-dom";
import { fontWeights } from "@/Utils/Theme/Palette";

const SPINNER_DELAY_MS = 250;

export const PageSpeedKeyPriorityFallback = () => {
	const theme = useTheme();
	const { t } = useTranslation();

	return (
		<EmptyState
			fullscreen
			title={t("pages.pageSpeed.fallback.title")}
			description={t("pages.pageSpeed.fallback.description")}
			alert={
				<NoticeBanner severity="warning">
					<Trans
						i18nKey="common.alerts.pageSpeedApiKey.content"
						components={{
							settingsLink: (
								<Link
									component={RouterLink}
									to="/settings"
									color={theme.palette.primary.main}
									fontWeight={fontWeights.semibold}
									sx={{
										textDecoration: "underline",
									}}
								/>
							),
						}}
					/>
				</NoticeBanner>
			}
		/>
	);
};

interface BasePageProps extends StackProps {
	loading?: boolean;
	error?: boolean;
	children: React.ReactNode;
	breadcrumbOverride?: string[];
	headerKey?: string;
	backTo?: string;
	backLabel?: string;
}

export const BasePage = ({
	loading,
	error,
	children,
	breadcrumbOverride,
	headerKey,
	backTo,
	backLabel,
	...props
}: BasePageProps) => {
	const theme = useTheme();
	const { t } = useTranslation();

	const header = (
		<Stack
			direction="row"
			alignItems="flex-start"
			justifyContent="space-between"
			gap={LAYOUT.SM}
		>
			{headerKey ? (
				<PageHeader
					title={t(`pages.${headerKey}.header.title`)}
					description={t(`pages.${headerKey}.header.description`)}
					backTo={backTo}
					backLabel={backLabel}
				/>
			) : (
				<Breadcrumb breadcrumbOverride={breadcrumbOverride} />
			)}
			<HeaderActions />
		</Stack>
	);

	if (loading) {
		return (
			<Stack
				spacing={theme.spacing(LAYOUT.LG)}
				height="100%"
			>
				{header}
				<Stack
					alignItems="center"
					justifyContent="center"
					flex={1}
				>
					<Fade
						in
						style={{ transitionDelay: `${SPINNER_DELAY_MS}ms` }}
					>
						<CircularProgress
							color="primary"
							size={28}
						/>
					</Fade>
				</Stack>
			</Stack>
		);
	}

	if (error) {
		return (
			<Stack spacing={theme.spacing(LAYOUT.LG)}>
				{header}
				<ErrorFallback
					title="Something went wrong..."
					subtitle="Please try again later"
				/>
			</Stack>
		);
	}
	return (
		<Stack
			spacing={theme.spacing(LAYOUT.LG)}
			{...props}
		>
			{header}
			{children}
		</Stack>
	);
};

interface BasePageWithStatesProps extends StackProps {
	loading: boolean;
	error: any;
	totalCount: number;
	description?: string;
	page: string;
	showActionButton?: boolean;
	actionButtonText: string;
	actionLink: string;
	children: React.ReactNode;
	headerKey?: string;
}

export const BasePageWithStates = ({
	loading,
	error,
	totalCount,
	page,
	description,
	showActionButton,
	actionButtonText,
	actionLink,
	children,
	headerKey,
	...props
}: BasePageWithStatesProps) => {
	const showLoading = loading && totalCount === 0;

	if (!loading && totalCount === 0) {
		return (
			<BasePage headerKey={headerKey}>
				<EmptyFallback
					showActionButton={showActionButton}
					description={description}
					title={page}
					actionButtonText={actionButtonText}
					actionLink={actionLink}
				/>
			</BasePage>
		);
	}

	return (
		<BasePage
			loading={showLoading}
			error={error}
			headerKey={headerKey}
			{...props}
		>
			{children}
		</BasePage>
	);
};

interface MonitorBasePageWithStatesProps extends StackProps {
	showActionButton?: boolean;
	loading: boolean;
	error: any;
	totalCount: number;
	page: string;
	actionLink?: string;
	children: React.ReactNode;
	priorityFallback?: React.ReactNode;
	headerKey?: string;
}

export const MonitorBasePageWithStates = ({
	showActionButton,
	loading,
	error,
	totalCount,
	page,
	actionLink,
	children,
	priorityFallback,
	headerKey,
	...props
}: MonitorBasePageWithStatesProps) => {
	const { t } = useTranslation();

	const showLoading = loading && totalCount === 0;

	if (priorityFallback) {
		return <BasePage headerKey={headerKey}>{priorityFallback}</BasePage>;
	}

	if (!loading && totalCount === 0) {
		return (
			<BasePage headerKey={headerKey}>
				<EmptyMonitorFallback
					showActionButton={showActionButton}
					page={page}
					title={t(`pages.${page}.fallback.title`)}
					description={t(`pages.${page}.fallback.description`)}
					actionButtonText={t(`pages.${page}.fallback.actionButton`)}
					actionLink={actionLink || ""}
				/>
			</BasePage>
		);
	}

	return (
		<BasePage
			loading={showLoading}
			error={error}
			headerKey={headerKey}
			{...props}
		>
			{children}
		</BasePage>
	);
};
