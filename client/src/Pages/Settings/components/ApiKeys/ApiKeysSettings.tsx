import Stack from "@mui/material/Stack";
import CircularProgress from "@mui/material/CircularProgress";
import { useTheme } from "@mui/material/styles";
import { BaseFallback, EmptyFallback, ErrorFallback } from "@/Components/design-elements";
import { ApiKeysTable } from "./ApiKeysTable";
import { McpSetup } from "./McpSetup";
import { McpEnabledBox } from "./McpEnabledBox";
import { Dialog } from "@/Components/inputs";
import { HeaderCreate } from "@/Components/common";
import { LAYOUT } from "@/Utils/Theme/constants";

import { useState } from "react";
import { useGet, useDelete } from "@/Hooks/UseApi";
import { useTranslation } from "react-i18next";
import type { ApiKey } from "@/Types/ApiKey";
import type { AppSettingsResponse } from "@/Types/Settings";

const CREATE_PATH = "/api-keys/create";

export const ApiKeysSettings = () => {
	const { t } = useTranslation();
	const theme = useTheme();

	const [selectedApiKey, setSelectedApiKey] = useState<ApiKey | null>(null);
	const isDialogOpen = Boolean(selectedApiKey);

	const {
		data: apiKeys,
		isLoading,
		isValidating,
		error,
		refetch,
	} = useGet<ApiKey[]>("/api-keys", {}, { keepPreviousData: true });

	const { deleteFn, loading: isDeleting } = useDelete();
	const { data: settings } = useGet<AppSettingsResponse>("/settings");

	const handleConfirm = async () => {
		if (!selectedApiKey) return;
		await deleteFn(`/api-keys/${selectedApiKey.id}`);
		setSelectedApiKey(null);
		refetch();
	};

	const handleCancel = () => {
		setSelectedApiKey(null);
	};

	const isFetching = isLoading || isValidating;
	const hasItems = (apiKeys?.length ?? 0) > 0;
	const isMcpEnabled = settings?.settings.mcpEnabled ?? false;

	if (error) {
		return (
			<ErrorFallback
				title={t("common.fallback.error.title")}
				subtitle={t("common.fallback.error.description")}
			/>
		);
	}

	if (isFetching && !hasItems) {
		return (
			<BaseFallback>
				<CircularProgress
					color="primary"
					size={28}
				/>
			</BaseFallback>
		);
	}

	if (!hasItems) {
		return (
			<Stack spacing={theme.spacing(LAYOUT.LG)}>
				<McpEnabledBox enabled={isMcpEnabled} />
				<EmptyFallback
					title={t("pages.apiKeys.fallback.title")}
					description={t("pages.apiKeys.fallback.description")}
					showActionButton
					actionButtonText={t("pages.apiKeys.fallback.actionButton")}
					actionLink={CREATE_PATH}
				/>
			</Stack>
		);
	}

	return (
		<Stack spacing={theme.spacing(LAYOUT.LG)}>
			<HeaderCreate
				path={CREATE_PATH}
				isLoading={isFetching}
				isAdmin
			/>
			<ApiKeysTable
				apiKeys={apiKeys ?? []}
				setSelectedApiKey={setSelectedApiKey}
			/>
			<McpEnabledBox enabled={isMcpEnabled} />
			{isMcpEnabled && <McpSetup />}
			<Dialog
				open={isDialogOpen}
				title={t("common.dialogs.delete.title")}
				content={t("pages.apiKeys.delete.description")}
				onConfirm={handleConfirm}
				onCancel={handleCancel}
				loading={isDeleting}
			/>
		</Stack>
	);
};
