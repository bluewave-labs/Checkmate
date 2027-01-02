import { BasePage, ConfigBox } from "@/Components/design-elements";
import { Button } from "@/Components/inputs";
import Stack from "@mui/material/Stack";
import { useTheme } from "@mui/material/styles";

import { useEffect } from "react";
import { useParams } from "react-router-dom";
import { useNavigate } from "react-router-dom";
import { FormProvider, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useGet, usePost, usePatch } from "@/Hooks/UseApi";
import { useNotificationForm } from "@/Hooks/useNotificationForm";
import type { NotificationFormData } from "@/Validation/notifications";
import type { Notification } from "@/Types/Notification";
import { useTranslation } from "react-i18next";
import { NotificationChannels, WebhookUrlChannels } from "@/Types/Notification";
import { FormTextField } from "@/Components/inputs/forms/FormTextField";
import { FormSecretField } from "@/Components/inputs/forms/FormSecretField";
import { FormSelectField } from "@/Components/inputs/forms/FormSelectField";
import { LAYOUT } from "@/Utils/Theme/constants";

const NotificationsCreatePage = () => {
	const { t } = useTranslation();
	const theme = useTheme();
	const navigate = useNavigate();
	const { notificationId } = useParams<{ notificationId: string }>();
	const isEditMode = Boolean(notificationId);

	const { data: existingNotification } = useGet<Notification>(
		isEditMode ? `/notifications/${notificationId}` : null
	);

	const { post, loading: isSubmitting } = usePost<NotificationFormData, Notification>();
	const { patch, loading: isPatching } = usePatch<NotificationFormData, Notification>();
	const { post: testPost, loading: isTesting } = usePost<
		NotificationFormData & { id?: string },
		void
	>();

	const { schema, defaults } = useNotificationForm({ data: existingNotification });

	const form = useForm<NotificationFormData>({
		resolver: zodResolver(schema),
		defaultValues: defaults,
	});

	const { watch, reset, handleSubmit, clearErrors, trigger, getValues, setValue } = form;

	useEffect(() => {
		reset(defaults);
	}, [defaults, reset]);

	const watchedType = watch("type");

	useEffect(() => {
		clearErrors();
		setValue("accessToken", "");
		setValue("webhookUrl", "");
		setValue("topic", "");
	}, [watchedType, clearErrors, setValue]);

	const isStoredType = existingNotification?.type === watchedType;
	const isAccessTokenSet = Boolean(isStoredType && existingNotification?.accessTokenSet);
	const isWebhookUrlSet = Boolean(isStoredType && existingNotification?.webhookUrlSet);
	const isTopicSet = Boolean(isStoredType && existingNotification?.topicSet);

	const usesWebhookUrl = (WebhookUrlChannels as readonly string[]).includes(watchedType);

	const onSubmit = async (data: NotificationFormData) => {
		const result = isEditMode
			? await patch(`/notifications/${notificationId}`, data)
			: await post("/notifications", data);
		if (result) {
			navigate("/notifications");
		}
	};

	const handleTest = async () => {
		const isValid = await trigger();
		if (!isValid) return;
		await testPost("/notifications/test", { ...getValues(), id: notificationId });
	};

	return (
		<FormProvider {...form}>
			<BasePage
				component="form"
				onSubmit={handleSubmit(onSubmit)}
			>
				<ConfigBox
					title={t("pages.notifications.form.notificationName.title")}
					subtitle={t("pages.notifications.form.notificationName.description")}
					rightContent={
						<FormTextField
							name="notificationName"
							fieldLabel={t("pages.notifications.form.notificationName.optionName")}
							placeholder={t("pages.notifications.form.notificationName.placeholder")}
						/>
					}
				/>
				<ConfigBox
					title={t("pages.notifications.form.type.title")}
					subtitle={t("pages.notifications.form.type.description")}
					rightContent={
						<FormSelectField
							name="type"
							fieldLabel={t("pages.notifications.form.type.optionType")}
							options={NotificationChannels.map((channel) => ({
								value: channel,
								label: t(`pages.notifications.form.type.value.${channel}`),
							}))}
						/>
					}
				/>
				{watchedType === "email" && (
					<ConfigBox
						title={t("pages.notifications.form.address.title")}
						subtitle={t("pages.notifications.form.address.description")}
						rightContent={
							<FormTextField
								name="address"
								fieldLabel={t("pages.notifications.form.address.optionAddress")}
								placeholder={t("pages.notifications.form.address.placeholderEmail")}
							/>
						}
					/>
				)}
				{usesWebhookUrl && (
					<ConfigBox
						title={t("pages.notifications.form.address.title")}
						subtitle={t("pages.notifications.form.address.description")}
						rightContent={
							<FormSecretField
								name="webhookUrl"
								isSet={isWebhookUrlSet}
								fieldLabel={t("pages.notifications.form.address.optionAddress")}
								placeholder={t("pages.notifications.form.address.placeholderWebhook")}
							/>
						}
					/>
				)}
				{watchedType === "pager_duty" && (
					<ConfigBox
						title={t("pages.notifications.form.pagerDuty.title")}
						subtitle={t("pages.notifications.form.pagerDuty.description")}
						rightContent={
							<FormSecretField
								name="accessToken"
								isSet={isAccessTokenSet}
								fieldLabel={t("pages.notifications.form.pagerDuty.optionIntegrationKey")}
								placeholder={t("pages.notifications.form.pagerDuty.placeholder")}
							/>
						}
					/>
				)}
				{watchedType === "ntfy" && (
					<ConfigBox
						title={t("pages.notifications.form.ntfy.title")}
						subtitle={t("pages.notifications.form.ntfy.description")}
						rightContent={
							<Stack spacing={theme.spacing(LAYOUT.MD)}>
								<FormTextField
									name="address"
									fieldLabel={t("pages.notifications.form.ntfy.optionServerUrl")}
									placeholder={t("pages.notifications.form.ntfy.placeholderServerUrl")}
								/>
								<FormSecretField
									name="topic"
									isSet={isTopicSet}
									fieldLabel={t("pages.notifications.form.ntfy.optionTopic")}
									placeholder={t("pages.notifications.form.ntfy.placeholderTopic")}
								/>
							</Stack>
						}
					/>
				)}
				{watchedType === "telegram" && (
					<ConfigBox
						title={t("pages.notifications.form.telegram.title")}
						subtitle={t("pages.notifications.form.telegram.description")}
						rightContent={
							<Stack spacing={theme.spacing(LAYOUT.MD)}>
								<FormSecretField
									name="accessToken"
									isSet={isAccessTokenSet}
									fieldLabel={t("pages.notifications.form.telegram.optionBotToken")}
									placeholder={t("pages.notifications.form.telegram.placeholderBotToken")}
								/>
								<FormTextField
									name="address"
									fieldLabel={t("pages.notifications.form.telegram.optionChatId")}
									placeholder={t("pages.notifications.form.telegram.placeholderChatId")}
								/>
								<FormTextField
									name="telegramThreadId"
									fieldLabel={t("pages.notifications.form.telegram.optionThreadId")}
									placeholder={t("pages.notifications.form.telegram.placeholderThreadId")}
								/>
							</Stack>
						}
					/>
				)}
				{watchedType === "pushover" && (
					<ConfigBox
						title={t("pages.notifications.form.pushover.title")}
						subtitle={t("pages.notifications.form.pushover.description")}
						rightContent={
							<Stack spacing={theme.spacing(LAYOUT.MD)}>
								<FormSecretField
									name="accessToken"
									isSet={isAccessTokenSet}
									fieldLabel={t("pages.notifications.form.pushover.optionAppToken")}
									placeholder={t("pages.notifications.form.pushover.placeholderAppToken")}
								/>

								<FormTextField
									name="address"
									fieldLabel={t("pages.notifications.form.pushover.optionUserKey")}
									placeholder={t("pages.notifications.form.pushover.placeholderUserKey")}
								/>
							</Stack>
						}
					/>
				)}
				{watchedType === "signalgrid" && (
					<ConfigBox
						title={t("pages.notifications.form.signalgrid.title")}
						subtitle={t("pages.notifications.form.signalgrid.description")}
						rightContent={
							<Stack spacing={theme.spacing(LAYOUT.MD)}>
								<FormSecretField
									name="accessToken"
									isSet={isAccessTokenSet}
									fieldLabel={t("pages.notifications.form.signalgrid.optionClientKey")}
									placeholder={t(
										"pages.notifications.form.signalgrid.placeholderClientKey"
									)}
								/>

								<FormTextField
									name="address"
									fieldLabel={t("pages.notifications.form.signalgrid.optionChannel")}
									placeholder={t(
										"pages.notifications.form.signalgrid.placeholderChannel"
									)}
								/>
							</Stack>
						}
					/>
				)}
				{watchedType === "teampager" && (
					<ConfigBox
						title={t("pages.notifications.form.teampager.title")}
						subtitle={t("pages.notifications.form.teampager.description")}
						rightContent={
							<Stack spacing={theme.spacing(LAYOUT.MD)}>
								<FormSecretField
									name="webhookUrl"
									isSet={isWebhookUrlSet}
									fieldLabel={t("pages.notifications.form.teampager.optionWebhookUrl")}
									placeholder={t(
										"pages.notifications.form.teampager.placeholderWebhookUrl"
									)}
								/>
								<FormSecretField
									name="accessToken"
									isSet={isAccessTokenSet}
									fieldLabel={t("pages.notifications.form.teampager.optionSecret")}
									placeholder={t("pages.notifications.form.teampager.placeholderSecret")}
								/>
							</Stack>
						}
					/>
				)}
				{watchedType === "twilio" && (
					<ConfigBox
						title={t("pages.notifications.form.twilio.title")}
						subtitle={t("pages.notifications.form.twilio.description")}
						rightContent={
							<Stack spacing={theme.spacing(LAYOUT.MD)}>
								<FormTextField
									name="accountSid"
									fieldLabel={t("pages.notifications.form.twilio.optionAccountSid")}
									placeholder={t("pages.notifications.form.twilio.placeholderAccountSid")}
								/>
								<FormSecretField
									name="accessToken"
									isSet={isAccessTokenSet}
									fieldLabel={t("pages.notifications.form.twilio.optionAuthToken")}
									placeholder={t("pages.notifications.form.twilio.placeholderAuthToken")}
								/>

								<FormTextField
									name="twilioPhoneNumber"
									fieldLabel={t("pages.notifications.form.twilio.optionFromNumber")}
									placeholder={t("pages.notifications.form.twilio.placeholderFromNumber")}
								/>

								<FormTextField
									name="phone"
									fieldLabel={t("pages.notifications.form.twilio.optionToNumber")}
									placeholder={t("pages.notifications.form.twilio.placeholderToNumber")}
								/>
							</Stack>
						}
					/>
				)}
				{watchedType === "matrix" && (
					<ConfigBox
						title={t("pages.notifications.form.matrix.title")}
						subtitle={t("pages.notifications.form.matrix.description")}
						rightContent={
							<Stack spacing={theme.spacing(LAYOUT.MD)}>
								<FormTextField
									name="homeserverUrl"
									fieldLabel={t("pages.notifications.form.homeServer.optionHomeServer")}
									placeholder={t("pages.notifications.form.homeServer.placeholder")}
								/>
								<FormTextField
									name="roomId"
									fieldLabel={t("pages.notifications.form.roomId.optionRoomId")}
									placeholder={t("pages.notifications.form.roomId.placeholder")}
								/>
								<FormSecretField
									name="accessToken"
									isSet={isAccessTokenSet}
									fieldLabel={t("pages.notifications.form.accessToken.optionAccessToken")}
									placeholder={t("pages.notifications.form.accessToken.placeholder")}
								/>
							</Stack>
						}
					/>
				)}
				<Stack
					direction="row"
					justifyContent="flex-end"
					spacing={theme.spacing(LAYOUT.XS)}
				>
					<Button
						variant="contained"
						color="primary"
						onClick={handleTest}
						loading={isTesting}
					>
						{t("common.buttons.test")}
					</Button>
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

export default NotificationsCreatePage;
