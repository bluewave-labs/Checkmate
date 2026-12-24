import { useMemo } from "react";
import { statusPageSchema, type StatusPageFormData } from "@/Validation/statusPage";
import type { StatusPage } from "@/Types/StatusPage";
import {
	DEFAULT_STATUS_PAGE_THEME,
	DEFAULT_STATUS_PAGE_THEME_MODE,
} from "@/Types/StatusPage";
import type { Monitor } from "@/Types/Monitor";
import { SYSTEM_TIMEZONE, toCanonicalTimezone } from "@/Utils/TimeUtils";
import { timezoneOptions } from "@/Utils/timezoneOptions";

interface UseStatusPageFormOptions {
	data?: StatusPage | null;
	monitors?: Monitor[] | null;
}

const defaultTimezone = timezoneOptions.some((tz) => tz.id === SYSTEM_TIMEZONE)
	? SYSTEM_TIMEZONE
	: "UTC";

const generateDefaultUrl = () => Math.floor(Math.random() * 1000000).toString();

const transformLogo = (logo: StatusPage["logo"]): StatusPageFormData["logo"] => {
	if (!logo || !logo.data) return null;
	return {
		data: `data:${logo.contentType};base64,${logo.data}`,
		contentType: logo.contentType,
	};
};

export const useStatusPageForm = ({
	data = null,
	monitors = null,
}: UseStatusPageFormOptions = {}) => {
	return useMemo(() => {
		const defaults: StatusPageFormData = {
			companyName: data?.companyName || "",
			url: data?.url || generateDefaultUrl(),
			customDomain: data?.customDomain ?? null,
			timezone: data
				? (toCanonicalTimezone(data.timezone) ?? data.timezone)
				: defaultTimezone,
			type: data?.type || ["uptime"],
			color: data?.color || "#13715B",
			monitors: data?.monitors || [],
			isPublished: data?.isPublished ?? false,
			showCharts: data?.showCharts ?? true,
			showUptimePercentage: data?.showUptimePercentage ?? true,
			showAdminLoginLink: data?.showAdminLoginLink ?? false,
			showInfrastructure: data?.showInfrastructure ?? false,
			showExpirationDates: data?.showExpirationDates ?? false,
			customCSS: data?.customCSS || "",
			theme: data?.theme ?? DEFAULT_STATUS_PAGE_THEME,
			themeMode: data?.themeMode ?? DEFAULT_STATUS_PAGE_THEME_MODE,
			logo: transformLogo(data?.logo),
		};

		return { schema: statusPageSchema, defaults };
	}, [data, monitors]);
};
