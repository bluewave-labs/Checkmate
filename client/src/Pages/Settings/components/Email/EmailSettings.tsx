import { useEffect } from "react";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import { FormProvider, useForm, type FieldPath } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useSelector } from "react-redux";
import { useTranslation } from "react-i18next";
import { mutate } from "swr";
import { CodeBlock, ConfigBox, TextLink } from "@/Components/design-elements";
import { Button } from "@/Components/inputs";
import { FormNumberField } from "@/Components/inputs/forms/FormNumberField";
import { FormSecretField } from "@/Components/inputs/forms/FormSecretField";
import { FormSwitchField } from "@/Components/inputs/forms/FormSwitchField";
import { FormTextField } from "@/Components/inputs/forms/FormTextField";
import { useGet, usePatch, usePost } from "@/Hooks/UseApi";
import { useEmailSettingsForm } from "@/Hooks/useEmailSettingsForm";
import { useIsSuperAdmin } from "@/Hooks/useIsAdmin";
import { LAYOUT } from "@/Utils/Theme/constants";
import type { AppSettingsResponse } from "@/Types/Settings";
import type { RootState } from "@/Types/state";
import type {
	EmailSettingsFormData,
	EmailSettingsFormInput,
} from "@/Validation/settings";

export const EmailSettings = () => {
	const theme = useTheme();
	const { t } = useTranslation();
	const isSuperAdmin = useIsSuperAdmin();
	const user = useSelector((state: RootState) => state.auth.user);
	const { data: fetchedSettings } = useGet<AppSettingsResponse>("/settings");
	const { patch, loading: isSaving } = usePatch<
		EmailSettingsFormData,
		AppSettingsResponse
	>();
	const { post: sendTestEmail, loading: isSendingTestEmail } = usePost();

	const isEmailPasswordSet = fetchedSettings?.settings.emailPasswordSet ?? false;
	const settingsVersion = fetchedSettings?.settings.updatedAt;

	const { schema, defaults } = useEmailSettingsForm({ data: fetchedSettings?.settings });

	const emailSwitches: { name: FieldPath<EmailSettingsFormInput>; label: string }[] = [
		{
			name: "systemEmailSecure",
			label: t("pages.settings.form.email.option.secure.label"),
		},
		{ name: "systemEmailPool", label: t("pages.settings.form.email.option.pool.label") },
		{
			name: "systemEmailIgnoreTLS",
			label: t("pages.settings.form.email.option.ignoreTLS.label"),
		},
		{
			name: "systemEmailRequireTLS",
			label: t("pages.settings.form.email.option.requireTLS.label"),
		},
		{
			name: "systemEmailRejectUnauthorized",
			label: t("pages.settings.form.email.option.rejectUnauthorized.label"),
		},
	];

	const form = useForm<EmailSettingsFormInput, unknown, EmailSettingsFormData>({
		resolver: zodResolver(schema),
		defaultValues: defaults,
		mode: "onChange",
	});

	useEffect(() => {
		form.reset(defaults);
	}, [defaults, form]);

	const typedEmailPassword = form.watch("systemEmailPassword");
	const isClearingEmailPassword = form.watch("clearSystemEmailPassword");
	const hasEmailPassword =
		Boolean(typedEmailPassword) || (isEmailPasswordSet && !isClearingEmailPassword);

	const handleSendTestEmail = async () => {
		const formValues = form.getValues();
		if (!user) {
			alert("User not authenticated");
			return;
		}
		if (
			!formValues.systemEmailHost ||
			!formValues.systemEmailPort ||
			!formValues.systemEmailAddress ||
			!hasEmailPassword
		) {
			alert("Please fill in all required email fields before testing.");
			return;
		}

		await sendTestEmail("/settings/test-email", {
			to: user.email,
			systemEmailHost: formValues.systemEmailHost,
			systemEmailPort: formValues.systemEmailPort,
			systemEmailAddress: formValues.systemEmailAddress,
			systemEmailSecure: formValues.systemEmailSecure,
			systemEmailPool: formValues.systemEmailPool,
			systemEmailIgnoreTLS: formValues.systemEmailIgnoreTLS,
			systemEmailRequireTLS: formValues.systemEmailRequireTLS,
			systemEmailRejectUnauthorized: formValues.systemEmailRejectUnauthorized,
			...(formValues.systemEmailPassword && {
				systemEmailPassword: formValues.systemEmailPassword,
			}),
			...(formValues.systemEmailUser && { systemEmailUser: formValues.systemEmailUser }),
			...(formValues.systemEmailDisplayName && {
				systemEmailDisplayName: formValues.systemEmailDisplayName,
			}),
			...(formValues.systemEmailTLSServername && {
				systemEmailTLSServername: formValues.systemEmailTLSServername,
			}),
			...(formValues.systemEmailConnectionHost && {
				systemEmailConnectionHost: formValues.systemEmailConnectionHost,
			}),
		});
	};

	const onSubmit = async (data: EmailSettingsFormData) => {
		const result = await patch("/settings/email", data);
		if (!result?.success) return;
		void mutate("/settings", result, { revalidate: false });
	};

	if (!isSuperAdmin) {
		return (
			<Typography color={theme.palette.text.secondary}>
				{t("pages.settings.form.email.superadminOnly")}
			</Typography>
		);
	}

	return (
		<FormProvider {...form}>
			<Stack
				component="form"
				onSubmit={form.handleSubmit(onSubmit)}
				gap={theme.spacing(LAYOUT.LG)}
			>
				<ConfigBox
					title={t("pages.settings.form.email.title")}
					subtitle={t("pages.settings.form.email.description")}
					leftContent={
						<Stack gap={theme.spacing(LAYOUT.MD)}>
							<TextLink
								text={t("pages.settings.form.email.descriptionTransport")}
								linkText={t("pages.settings.form.email.descriptionTransportLink")}
								href="https://nodemailer.com/smtp/"
								target="_blank"
							/>
							{(() => {
								const address = form.watch("systemEmailAddress") || "";
								const displayName = form.watch("systemEmailDisplayName")?.trim();
								return (
									<>
										<CodeBlock>
											{JSON.stringify(
												{
													host: form.watch("systemEmailHost") || "",
													port: form.watch("systemEmailPort") || "",
													secure: form.watch("systemEmailSecure") ?? false,
													auth: {
														user: form.watch("systemEmailUser") || address,
														pass: "<your_password>",
													},
													name: form.watch("systemEmailConnectionHost") || "localhost",
													pool: form.watch("systemEmailPool") ?? false,
													tls: {
														rejectUnauthorized:
															form.watch("systemEmailRejectUnauthorized") ?? true,
														ignoreTLS: form.watch("systemEmailIgnoreTLS") ?? false,
														requireTLS: form.watch("systemEmailRequireTLS") ?? false,
														servername: form.watch("systemEmailTLSServername") || "",
													},
												},
												null,
												2
											)}
										</CodeBlock>
										{address && (
											<CodeBlock>
												{`From: ${displayName ? `"${displayName}" <${address}>` : address}`}
											</CodeBlock>
										)}
									</>
								);
							})()}
						</Stack>
					}
					rightContent={
						<Stack gap={theme.spacing(LAYOUT.MD)}>
							{/* Email Host */}
							<FormTextField
								name="systemEmailHost"
								fieldLabel={t("pages.settings.form.email.option.host.label")}
								placeholder={t("pages.settings.form.email.option.host.placeholder")}
							/>

							{/* Email Port */}
							<FormNumberField
								name="systemEmailPort"
								fieldLabel={t("pages.settings.form.email.option.port.label")}
								placeholder={t("pages.settings.form.email.option.port.placeholder")}
							/>

							{/* Email Address */}
							<FormTextField
								name="systemEmailAddress"
								type="email"
								fieldLabel={t("pages.settings.form.email.option.address.label")}
								placeholder={t("pages.settings.form.email.option.address.placeholder")}
							/>

							{/* Email Display Name (Optional) */}
							<FormTextField
								name="systemEmailDisplayName"
								fieldLabel={t("pages.settings.form.email.option.displayName.label")}
								placeholder={t(
									"pages.settings.form.email.option.displayName.placeholder"
								)}
							/>

							{/* Email User (Optional) */}
							<FormTextField
								name="systemEmailUser"
								fieldLabel={t("pages.settings.form.email.option.user.label")}
								placeholder={t("pages.settings.form.email.option.user.placeholder")}
							/>

							{/* Email Password with Reset Pattern */}
							<FormSecretField
								key={settingsVersion}
								name="systemEmailPassword"
								clearName="clearSystemEmailPassword"
								isSet={isEmailPasswordSet}
								fieldLabel={t("pages.settings.form.email.option.password.label")}
								placeholder={t("pages.settings.form.email.option.password.placeholder")}
							/>

							{/* TLS Servername (Optional) */}
							<FormTextField
								name="systemEmailTLSServername"
								fieldLabel={t("pages.settings.form.email.option.tlsServername.label")}
								placeholder={t(
									"pages.settings.form.email.option.tlsServername.placeholder"
								)}
							/>

							{/* Connection Host (Optional) */}
							<FormTextField
								name="systemEmailConnectionHost"
								fieldLabel={t("pages.settings.form.email.option.connectionHost.label")}
								placeholder={t(
									"pages.settings.form.email.option.connectionHost.placeholder"
								)}
							/>

							{/* Boolean Switches */}
							<Box
								display={"flex"}
								flexDirection={"column"}
								gap={theme.spacing(LAYOUT.XS)}
							>
								{emailSwitches.map(({ name, label }) => (
									<FormSwitchField
										key={name}
										name={name}
										label={label}
										labelPlacement="start"
									/>
								))}
							</Box>

							{/* Test Email Button */}
							<Box>
								<Button
									variant="contained"
									loading={isSendingTestEmail}
									onClick={handleSendTestEmail}
									disabled={
										!form.watch("systemEmailHost") ||
										!form.watch("systemEmailPort") ||
										!form.watch("systemEmailAddress") ||
										!hasEmailPassword
									}
								>
									{t("common.buttons.sendTestEmail")}
								</Button>
							</Box>
						</Stack>
					}
				/>
				<Stack
					direction="row"
					justifyContent="flex-end"
				>
					<Button
						loading={isSaving}
						type="submit"
						variant="contained"
						color="primary"
					>
						{t("common.buttons.save")}
					</Button>
				</Stack>
			</Stack>
		</FormProvider>
	);
};
