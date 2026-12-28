import { useMemo } from "react";
import { emailSettingsSchema, type EmailSettingsFormInput } from "@/Validation/settings";
import type { Settings } from "@/Types/Settings";

interface UseEmailSettingsFormOptions {
	data?: Settings | null;
}

export const useEmailSettingsForm = ({ data }: UseEmailSettingsFormOptions) => {
	return useMemo(() => {
		const defaults: EmailSettingsFormInput = {
			systemEmailIgnoreTLS: data?.systemEmailIgnoreTLS ?? false,
			systemEmailRequireTLS: data?.systemEmailRequireTLS ?? false,
			systemEmailRejectUnauthorized: data?.systemEmailRejectUnauthorized ?? true,
			systemEmailSecure: data?.systemEmailSecure ?? false,
			systemEmailPool: data?.systemEmailPool ?? false,
			systemEmailHost: data?.systemEmailHost || "",
			systemEmailUser: data?.systemEmailUser || "",
			systemEmailAddress: data?.systemEmailAddress || "",
			systemEmailDisplayName: data?.systemEmailDisplayName || "",
			systemEmailConnectionHost: data?.systemEmailConnectionHost || "localhost",
			systemEmailTLSServername: data?.systemEmailTLSServername || "",
			systemEmailPort: data?.systemEmailPort,
			systemEmailPassword: "",
			clearSystemEmailPassword: false,
		};

		return { schema: emailSettingsSchema, defaults };
	}, [data]);
};
