import { BasePage, ConfigBox } from "@/Components/design-elements";
import { LAYOUT } from "@/Utils/Theme/constants";
import { Button } from "@/Components/inputs";
import Stack from "@mui/material/Stack";
import { useTheme } from "@mui/material/styles";

import { useEffect } from "react";
import { useParams } from "react-router-dom";
import { useNavigate } from "react-router-dom";
import { useForm, FormProvider } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { mutate } from "swr";
import { useGet, usePost, usePatch } from "@/Hooks/UseApi";
import type { ProxyFormData } from "@/Validation/proxy";
import { ProxyProtocols, type ProxyResponse } from "@/Types/Proxy";
import { useTranslation } from "react-i18next";
import { useProxiesForm } from "@/Hooks/useProxiesForm";
import { FormTextField } from "@/Components/inputs/forms/FormTextField";
import { FormSelectField } from "@/Components/inputs/forms/FormSelectField";
import { useMemo } from "react";
import { FormNumberField } from "@/Components/inputs/forms/FormNumberField";
import { FormSecretField } from "@/Components/inputs/forms/FormSecretField";
const ProxiesCreatePage = () => {
	const { t } = useTranslation();
	const theme = useTheme();
	const navigate = useNavigate();
	const { proxyId } = useParams<{ proxyId: string }>();
	const isEditMode = Boolean(proxyId);

	const { data: existingProxy } = useGet<ProxyResponse>(
		isEditMode ? `/proxies/${proxyId}` : null
	);

	const { post, loading: isSubmitting } = usePost<ProxyFormData, ProxyResponse>();
	const { patch, loading: isPatching } = usePatch<ProxyFormData, ProxyResponse>();

	const { schema, defaults } = useProxiesForm({ data: existingProxy });

	const form = useForm<ProxyFormData>({
		resolver: zodResolver(schema),
		defaultValues: defaults,
	});

	const { reset, handleSubmit } = form;

	const protocolOptions = useMemo(
		() =>
			ProxyProtocols.map((protocol) => ({
				value: protocol,
				label: protocol,
			})),
		[]
	);

	useEffect(() => {
		reset(defaults);
	}, [defaults, reset]);

	const onSubmit = async (data: ProxyFormData) => {
		const clearUsername = Boolean(existingProxy?.username) && !data.username;
		const payload = { ...data, clearUsername };
		const result = isEditMode
			? await patch(`/proxies/${proxyId}`, payload)
			: await post("/proxies", payload);
		if (result?.success) {
			await mutate((key) => typeof key === "string" && key.startsWith("/proxies"));
			navigate("/settings?tab=proxies");
		}
	};

	return (
		<FormProvider {...form}>
			<BasePage
				component="form"
				onSubmit={handleSubmit(onSubmit)}
			>
				<ConfigBox
					title={t("pages.proxies.form.name.title")}
					subtitle={t("pages.proxies.form.name.description")}
					rightContent={
						<FormTextField
							name="name"
							fieldLabel={t("pages.proxies.form.name.optionName")}
							placeholder={t("pages.proxies.form.name.placeholder")}
						/>
					}
				/>
				<ConfigBox
					title={t("pages.proxies.form.server.title")}
					subtitle={t("pages.proxies.form.server.description")}
					rightContent={
						<Stack gap={theme.spacing(LAYOUT.MD)}>
							<FormSelectField
								name="protocol"
								fieldLabel={t("pages.proxies.form.server.option.protocol.label")}
								options={protocolOptions}
							/>
							<FormTextField
								name="host"
								fieldLabel={t("pages.proxies.form.server.option.host.label")}
								placeholder={t("pages.proxies.form.server.option.host.placeholder")}
							/>
							<FormNumberField
								name="port"
								fieldLabel={t("pages.proxies.form.server.option.port.label")}
							/>
						</Stack>
					}
				/>

				<ConfigBox
					title={t("pages.proxies.form.auth.title")}
					subtitle={t("pages.proxies.form.auth.description")}
					rightContent={
						<Stack gap={theme.spacing(LAYOUT.MD)}>
							<FormTextField
								name="username"
								fieldLabel={t("pages.proxies.form.auth.option.username.label")}
								placeholder={t("pages.proxies.form.auth.option.username.placeholder")}
							/>
							<FormSecretField
								name="password"
								clearName="clearPassword"
								isSet={existingProxy?.passwordSet ?? false}
								fieldLabel={t("pages.proxies.form.auth.option.password.label")}
							/>
						</Stack>
					}
				/>

				<Stack
					direction="row"
					justifyContent="flex-end"
					spacing={theme.spacing(LAYOUT.XS)}
				>
					<Button
						loading={isSubmitting || isPatching}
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

export default ProxiesCreatePage;
