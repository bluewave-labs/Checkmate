import { BasePage, ConfigBox, CopyRow } from "@/Components/design-elements";
import { Button } from "@/Components/inputs";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";

import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useForm, FormProvider } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { mutate } from "swr";
import { useGet, usePost } from "@/Hooks/UseApi";
import { apiKeySchema, type ApiKeyFormData } from "@/Validation/apiKey";
import {
	API_KEY_ACCESS_SCOPES,
	ApiKeyAccessLevels,
	ApiKeyRoles,
	type ApiKeyRole,
	type CreatedApiKey,
} from "@/Types/ApiKey";
import { useTranslation } from "react-i18next";
import { FormTextField } from "@/Components/inputs/forms/FormTextField";
import { FormRadioGroup } from "@/Components/inputs/forms/FormRadioGroupField";
import { LAYOUT } from "@/Utils/Theme/constants";
import { McpSetup } from "@/Pages/Settings/components/ApiKeys/McpSetup";
import type { AppSettingsResponse } from "@/Types/Settings";

const LIST_PATH = "/settings?tab=apiKeys";

type CreateApiKeyBody = { name: string; role: ApiKeyRole; scopes: string[] };

const ApiKeysCreatePage = () => {
	const { t } = useTranslation();
	const theme = useTheme();
	const navigate = useNavigate();
	const [createdKey, setCreatedKey] = useState<string | null>(null);

	const { post, loading: isSubmitting } = usePost<CreateApiKeyBody, CreatedApiKey>();
	const { data: settings } = useGet<AppSettingsResponse>("/settings");

	const form = useForm<ApiKeyFormData>({
		resolver: zodResolver(apiKeySchema),
		defaultValues: { name: "", role: "user", access: "read" },
	});

	const roleOptions = ApiKeyRoles.map((role) => ({
		value: role,
		label: t(`common.auth.roles.${role}`),
		description: t(`pages.apiKeys.role.${role}.description`),
	}));

	const role = form.watch("role");
	const isAdminKey = role === "admin";

	useEffect(() => {
		if (isAdminKey) return;
		form.setValue("access", "read");
	}, [isAdminKey, form]);

	const accessLevels = ApiKeyAccessLevels.filter(
		(level) => isAdminKey || level === "read"
	);

	const accessOptions = accessLevels.map((level) => ({
		value: level,
		label: t(`pages.apiKeys.access.${level}.label`),
		description: t(`pages.apiKeys.access.${level}.description`),
	}));

	const onSubmit = async ({ name, role, access }: ApiKeyFormData) => {
		const result = await post("/api-keys", {
			name,
			role,
			scopes: API_KEY_ACCESS_SCOPES[access],
		});
		if (!result?.success || !result.data) return;
		await mutate((key) => typeof key === "string" && key.startsWith("/api-keys"));
		setCreatedKey(result.data.key);
	};

	if (createdKey) {
		return (
			<BasePage>
				<ConfigBox
					title={t("pages.apiKeys.created.title")}
					subtitle={t("pages.apiKeys.created.description")}
					rightContent={
						<Stack spacing={theme.spacing(LAYOUT.MD)}>
							<CopyRow
								label={t("pages.apiKeys.created.keyLabel")}
								value={createdKey}
							/>
							<Typography color={theme.palette.warning.main}>
								{t("pages.apiKeys.created.copyNow")}
							</Typography>
						</Stack>
					}
				/>
				{settings?.settings.mcpEnabled && <McpSetup apiKey={createdKey} />}
				<Stack
					direction="row"
					justifyContent="flex-end"
					spacing={theme.spacing(LAYOUT.XS)}
				>
					<Button
						variant="contained"
						color="primary"
						onClick={() => navigate(LIST_PATH)}
					>
						{t("pages.apiKeys.created.done")}
					</Button>
				</Stack>
			</BasePage>
		);
	}

	return (
		<FormProvider {...form}>
			<BasePage
				component="form"
				onSubmit={form.handleSubmit(onSubmit)}
			>
				<ConfigBox
					title={t("pages.apiKeys.form.name.title")}
					subtitle={t("pages.apiKeys.form.name.description")}
					rightContent={
						<FormTextField
							name="name"
							fieldLabel={t("pages.apiKeys.form.name.optionName")}
							placeholder={t("pages.apiKeys.form.name.placeholder")}
						/>
					}
				/>
				<ConfigBox
					title={t("pages.apiKeys.form.role.title")}
					subtitle={t("pages.apiKeys.form.role.description")}
					rightContent={
						<FormRadioGroup
							name="role"
							options={roleOptions}
						/>
					}
				/>
				<ConfigBox
					title={t("pages.apiKeys.form.access.title")}
					subtitle={t("pages.apiKeys.form.access.description")}
					rightContent={
						<FormRadioGroup
							name="access"
							options={accessOptions}
						/>
					}
				/>

				<Stack
					direction="row"
					justifyContent="flex-end"
					spacing={theme.spacing(LAYOUT.XS)}
				>
					<Button
						loading={isSubmitting}
						type="submit"
						variant="contained"
						color="primary"
					>
						{t("common.buttons.save")}
					</Button>
				</Stack>
			</BasePage>
		</FormProvider>
	);
};

export default ApiKeysCreatePage;
