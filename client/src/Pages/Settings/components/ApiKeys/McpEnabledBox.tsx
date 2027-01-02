import { useTranslation } from "react-i18next";
import { mutate } from "swr";
import { ConfigBox } from "@/Components/design-elements";
import { SwitchComponent } from "@/Components/inputs";
import { usePatch } from "@/Hooks/UseApi";
import type { AppSettingsResponse } from "@/Types/Settings";

export const McpEnabledBox = ({ enabled }: { enabled: boolean }) => {
	const { t } = useTranslation();
	const { patch, loading } = usePatch<{ mcpEnabled: boolean }, AppSettingsResponse>();

	const handleChange = async (checked: boolean) => {
		const result = await patch("/settings", { mcpEnabled: checked });
		if (!result?.success) return;
		void mutate("/settings", result, { revalidate: false });
	};

	return (
		<ConfigBox
			title={t("pages.apiKeys.mcp.enable.title")}
			subtitle={t("pages.apiKeys.mcp.enable.description")}
			rightContent={
				<SwitchComponent
					checked={enabled}
					disabled={loading}
					onChange={(_, checked) => void handleChange(checked)}
				/>
			}
		/>
	);
};
