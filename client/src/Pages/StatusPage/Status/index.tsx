import { BasePage, BaseFallback, EmptyState } from "@/Components/design-elements";
import { RenderErrorFallback } from "@/Components/design-elements/Fallback";
import Typography from "@mui/material/Typography";
import { Link, useSearchParams } from "react-router-dom";
import Stack from "@mui/material/Stack";
import Box from "@mui/material/Box";

import { useTheme } from "@mui/material";
import { useTranslation } from "react-i18next";
import { useIsAdmin } from "@/Hooks/useIsAdmin";
import { useLocation, useParams } from "react-router-dom";
import { useGet } from "@/Hooks/UseApi";
import {
	isStatusPageChartMode,
	isStatusPageRange,
	resolveStatusPageTheme,
	type StatusPageChartMode,
	type StatusPageRange,
} from "@/Types/StatusPage";
import {
	PUBLIC_STATUS_PAGE_PREFIX,
	type StatusPageResponse,
	type StatusPageTheme,
} from "@/Types/StatusPage";
import {
	buildStatusPageApiPath,
	getStatusPagePreviewUrl,
	getStatusPagePublicUrl,
	isCustomDomainHost,
} from "@/Utils/statusPageUrl";
import { cssReferencesExternalResource } from "@/Utils/customCss";
import { HeaderStatusPageControls } from "@/Pages/StatusPage/Status/Components/HeaderStatusPageControls";
import { StatusPageThemeProvider } from "@/Pages/StatusPage/Status/themes/StatusPageThemeProvider";
import {
	BaseStatusPage,
	type ThemeConfig,
} from "@/Pages/StatusPage/Status/themes/shared/BaseStatusPage";
import { BrowserFrame } from "@/Pages/StatusPage/Status/themes/BrowserFrame";
import { refinedStyles } from "@/Pages/StatusPage/Status/themes/refined/styles";
import { RefinedHeader } from "@/Pages/StatusPage/Status/themes/refined/RefinedHeader";
import { RefinedHero } from "@/Pages/StatusPage/Status/themes/refined/RefinedHero";
import { modernStyles } from "@/Pages/StatusPage/Status/themes/modern/styles";
import { ModernHeader } from "@/Pages/StatusPage/Status/themes/modern/ModernHeader";
import { ModernHero } from "@/Pages/StatusPage/Status/themes/modern/ModernHero";
import { boldStyles } from "@/Pages/StatusPage/Status/themes/bold/styles";
import { BoldHeader } from "@/Pages/StatusPage/Status/themes/bold/BoldHeader";
import { BoldHero } from "@/Pages/StatusPage/Status/themes/bold/BoldHero";
import { editorialStyles } from "@/Pages/StatusPage/Status/themes/editorial/styles";
import { EditorialHeader } from "@/Pages/StatusPage/Status/themes/editorial/EditorialHeader";
import { EditorialHero } from "@/Pages/StatusPage/Status/themes/editorial/EditorialHero";
import { minimalStyles } from "@/Pages/StatusPage/Status/themes/minimal/styles";
import { LAYOUT } from "@/Utils/Theme/constants";

const STATUS_PAGE_ERROR_RETRY_MS = 60_000;
const STATUS_PAGE_MISSING_STATUSES = [401, 403, 404];

const THEME_CONFIGS: Record<StatusPageTheme, ThemeConfig<any>> = {
	refined: {
		createStyles: refinedStyles,
		HeaderSlot: RefinedHeader,
		HeroSlot: RefinedHero,
	},
	modern: {
		createStyles: modernStyles,
		HeaderSlot: ModernHeader,
		HeroSlot: ModernHero,
		overallStatusOptions: { iconSize: 20 },
	},
	bold: {
		createStyles: boldStyles,
		HeaderSlot: BoldHeader,
		HeroSlot: BoldHero,
		overallStatusOptions: { iconSize: 18 },
	},
	editorial: {
		createStyles: editorialStyles,
		HeaderSlot: EditorialHeader,
		HeroSlot: EditorialHero,
		overallStatusOptions: { allUpKey: "pages.statusPages.editorial.allUp" },
	},
	minimal: {
		createStyles: minimalStyles,
		HeaderSlot: RefinedHeader,
		HeroSlot: RefinedHero,
	},
};

const StatusPageView = () => {
	const theme = useTheme();
	const { t } = useTranslation();
	const { url } = useParams();
	const isAdmin = useIsAdmin();
	const location = useLocation();
	const [searchParams, setSearchParams] = useSearchParams();

	const onRangeChange = (next: StatusPageRange) => {
		const updated = new URLSearchParams(searchParams);
		if (next === "latest") {
			updated.delete("range");
		} else {
			updated.set("range", next);
		}
		setSearchParams(updated, { replace: true });
	};

	const onChartModeChange = (next: StatusPageChartMode) => {
		const updated = new URLSearchParams(searchParams);
		if (next === "heatmap") {
			updated.delete("view");
		} else {
			updated.set("view", next);
		}
		setSearchParams(updated, { replace: true });
	};

	const onCustomDomainHost = isCustomDomainHost();
	const isPublic =
		onCustomDomainHost || location.pathname.startsWith(PUBLIC_STATUS_PAGE_PREFIX);

	const rawRange = searchParams.get("range");
	const range = isStatusPageRange(rawRange) ? rawRange : "latest";
	const rawView = searchParams.get("view");
	const chartMode = isStatusPageChartMode(rawView) ? rawView : "heatmap";

	const apiUrl = buildStatusPageApiPath({
		url,
		useCustomDomain: onCustomDomainHost,
		range,
	});

	const { data, isLoading, error } = useGet<StatusPageResponse>(
		apiUrl,
		{},
		{
			keepPreviousData: true,
			refreshInterval: () =>
				range === "latest" && document.visibilityState === "visible" ? 10000 : 60000,
			refreshWhenHidden: isPublic,
			shouldRetryOnError: isPublic,
			onErrorRetry: (_error, _key, _config, revalidate, { retryCount }) => {
				setTimeout(() => {
					revalidate({ retryCount });
				}, STATUS_PAGE_ERROR_RETRY_MS);
			},
		}
	);

	const statusPage = data?.statusPage;
	const monitors = data?.monitors ?? [];

	if (!statusPage && STATUS_PAGE_MISSING_STATUSES.includes(error?.response?.status)) {
		const notFound = (
			<EmptyState
				fullscreen
				title={t("pages.statusPages.details.notFound.title")}
				description={t("pages.statusPages.details.notFound.description")}
			/>
		);
		if (isPublic) return notFound;
		return <BasePage>{notFound}</BasePage>;
	}

	if (!statusPage && isPublic) {
		if (error) return <RenderErrorFallback />;
		return null;
	}

	if (!statusPage) {
		return (
			<BasePage
				loading={isLoading}
				error={Boolean(error)}
			>
				{null}
			</BasePage>
		);
	}

	if (monitors.length === 0) {
		return (
			<BasePage
				loading={isLoading}
				error={error}
				breadcrumbOverride={isPublic ? [] : undefined}
			>
				<Stack alignItems={"center"}>
					<BaseFallback>
						<Typography
							variant="h1"
							marginY={theme.spacing(LAYOUT.XS)}
							color={theme.palette.text.secondary}
						>
							{t("pages.statusPages.details.empty.title")}
						</Typography>
						{isAdmin && (
							<Link to={`/status/configure/${url}`}>
								{t("pages.statusPages.details.empty.addMonitor")}
							</Link>
						)}
					</BaseFallback>
				</Stack>
			</BasePage>
		);
	}

	// Public route: render directly on the viewport, themed background covers everything.
	if (isPublic) {
		const themeConfig = THEME_CONFIGS[resolveStatusPageTheme(statusPage.theme)];
		const customCss =
			statusPage.customCSS && !cssReferencesExternalResource(statusPage.customCSS)
				? statusPage.customCSS
				: "";
		return (
			<StatusPageThemeProvider
				theme={statusPage.theme}
				themeMode={statusPage.themeMode}
				timezone={statusPage.timezone}
				brandColor={statusPage.color}
				paintBody
			>
				{customCss && <style>{customCss}</style>}
				<BaseStatusPage
					statusPage={statusPage}
					monitors={monitors}
					maintenanceWindows={data.maintenanceWindows ?? []}
					config={themeConfig}
					range={range}
					onRangeChange={onRangeChange}
					chartMode={chartMode}
					onChartModeChange={onChartModeChange}
					bucketTimezone={data.bucketTimezone ?? "UTC"}
					checkTTLDays={data.checkTTLDays}
					isPublic={isPublic}
					hasError={Boolean(error)}
				/>
			</StatusPageThemeProvider>
		);
	}

	const publicUrl = getStatusPagePublicUrl(statusPage);
	const previewUrl = getStatusPagePreviewUrl(statusPage);
	return (
		<BasePage
			loading={isLoading}
			error={error}
			breadcrumbOverride={undefined}
			sx={{ flex: 1, minHeight: 0 }}
		>
			<HeaderStatusPageControls
				isAdmin={isAdmin}
				statusPage={statusPage}
				isPublic={false}
			/>
			<StatusPageThemeProvider
				theme={statusPage.theme}
				themeMode={statusPage.themeMode}
				timezone={statusPage.timezone}
				transparent
			>
				<BrowserFrame url={publicUrl}>
					<Box
						component="iframe"
						src={previewUrl}
						title={t("pages.statusPages.preview.title")}
						flex={1}
						width="100%"
						border={0}
					/>
				</BrowserFrame>
			</StatusPageThemeProvider>
		</BasePage>
	);
};

export default StatusPageView;
