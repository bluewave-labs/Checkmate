import Link from "@mui/material/Link";
import { NoticeBanner } from "@/Components/design-elements";

import { Link as RouterLink } from "react-router-dom";
import { useTheme } from "@mui/material/styles";
import { useTranslation } from "react-i18next";
import { useGet } from "@/Hooks/UseApi";
import { useIsAdmin } from "@/Hooks/useIsAdmin";
import { CHECK_TTL_SENTINEL } from "@/Types/Check";
import { DateRangeDays, type DateRange } from "@/Types/Query";
import type { AppSettingsResponse } from "@/Types/Settings";
import { fontWeights } from "@/Utils/Theme/Palette";

const MIN_RETENTION_DAYS = 1;
const RETENTION_SETTINGS_PATH = "/settings?tab=monitoring";

const getSettingsUrl = (dateRange: DateRange) => {
	const rangeDays = DateRangeDays[dateRange];
	if (rangeDays <= MIN_RETENTION_DAYS) {
		return null;
	}
	if (!Number.isFinite(rangeDays)) {
		return null;
	}
	return "/settings";
};

export const RangeExceedsRetentionNotice = ({ dateRange }: { dateRange: DateRange }) => {
	const { t } = useTranslation();
	const theme = useTheme();
	const isAdmin = useIsAdmin();
	const { data } = useGet<AppSettingsResponse>(getSettingsUrl(dateRange), undefined, {
		revalidateOnFocus: false,
	});
	const settings = data?.settings;

	if (settings === undefined) return null;
	const retentionDays = Math.max(settings.checkTTL, settings.rollupTTL);
	if (retentionDays >= CHECK_TTL_SENTINEL) return null;
	if (DateRangeDays[dateRange] <= retentionDays) return null;

	return (
		<NoticeBanner>
			{t("components.headerTimeRange.rangeExceedsRetention", { days: retentionDays })}
			{isAdmin && (
				<>
					{" "}
					<Link
						component={RouterLink}
						to={RETENTION_SETTINGS_PATH}
						color={theme.palette.primary.main}
						fontWeight={fontWeights.semibold}
						underline="always"
					>
						{t("components.headerTimeRange.retentionSettingsLink")}
					</Link>
				</>
			)}
		</NoticeBanner>
	);
};
