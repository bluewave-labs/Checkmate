import { useMemo } from "react";
import { settingsSchema } from "@/Validation/settings";
import { ROLLUP_TTL_DEFAULT_DAYS } from "@/Types/Check";
import type { Settings } from "@/Types/Settings";
import type { SettingsFormInput } from "@/Validation/settings";

interface UseSettingsFormOptions {
	data?: Settings | null;
}
export const useSettingsForm = ({ data = null }: UseSettingsFormOptions = {}) => {
	return useMemo(() => {
		const defaults: SettingsFormInput = {
			showURL: data?.showURL ?? false,
			checkTTL: data?.checkTTL ?? 30,
			rollupTTL: data?.rollupTTL ?? ROLLUP_TTL_DEFAULT_DAYS,
			pagespeedApiKey: "",
			clearPagespeedApiKey: false,
			globalProxyEnabled: data?.globalProxyEnabled ?? false,
			globalProxyId: data?.globalProxyId ?? null,
			egressCheckEnabled: data?.egressCheckEnabled ?? false,
			egressCheckTargets: (data?.egressCheckTargets ?? []).join("\n"),
		};

		return { schema: settingsSchema, defaults };
	}, [data]);
};
