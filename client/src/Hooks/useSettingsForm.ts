import { useMemo } from "react";
import { settingsSchema } from "@/Validation/settings";
import { ROLLUP_TTL_DEFAULT_DAYS } from "@/Types/Check";
import type { Settings } from "@/Types/Settings";
import type { SettingsFormInput } from "@/Validation/settings";

interface UseSettingsFormOptions {
	data?: Settings | null;
	canEditEmail?: boolean;
}
export const useSettingsForm = ({
	data = null,
	canEditEmail = false,
}: UseSettingsFormOptions = {}) => {
	return useMemo(() => {
		const emailData = canEditEmail ? data : null;
		const defaults: SettingsFormInput = {
			systemEmailIgnoreTLS: emailData?.systemEmailIgnoreTLS ?? false,
			systemEmailRequireTLS: emailData?.systemEmailRequireTLS ?? false,
			systemEmailRejectUnauthorized: emailData?.systemEmailRejectUnauthorized ?? true,
			systemEmailSecure: emailData?.systemEmailSecure ?? false,
			systemEmailPool: emailData?.systemEmailPool ?? false,
			showURL: data?.showURL ?? false,
			systemEmailHost: emailData?.systemEmailHost || "",
			systemEmailUser: emailData?.systemEmailUser || "",
			systemEmailAddress: emailData?.systemEmailAddress || "",
			systemEmailDisplayName: emailData?.systemEmailDisplayName || "",
			systemEmailConnectionHost: emailData?.systemEmailConnectionHost || "localhost",
			systemEmailTLSServername: emailData?.systemEmailTLSServername || "",
			systemEmailPort: emailData?.systemEmailPort,
			globalThresholds: {
				cpu:
					data?.globalThresholds?.cpu && data.globalThresholds.cpu >= 1
						? data.globalThresholds.cpu
						: 80,
				memory:
					data?.globalThresholds?.memory && data.globalThresholds.memory >= 1
						? data.globalThresholds.memory
						: 80,
				disk:
					data?.globalThresholds?.disk && data.globalThresholds.disk >= 1
						? data.globalThresholds.disk
						: 80,
				temperature:
					data?.globalThresholds?.temperature && data.globalThresholds.temperature >= 1
						? data.globalThresholds.temperature
						: 80,
			},
			checkTTL: data?.checkTTL ?? 30,
			rollupTTL: data?.rollupTTL ?? ROLLUP_TTL_DEFAULT_DAYS,
			pagespeedApiKey: "",
			clearPagespeedApiKey: false,
			systemEmailPassword: "",
			clearSystemEmailPassword: false,
			globalProxyEnabled: data?.globalProxyEnabled ?? false,
			globalProxyId: data?.globalProxyId ?? null,
			egressCheckEnabled: data?.egressCheckEnabled ?? false,
			egressCheckTargets: (data?.egressCheckTargets ?? []).join("\n"),
		};

		return { schema: settingsSchema, defaults };
	}, [data, canEditEmail]);
};
