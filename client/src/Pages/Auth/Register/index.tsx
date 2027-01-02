import { BaseAuthPage } from "@/Pages/Auth/components/BaseAuthPage";
import { Button } from "@/Components/inputs";
import Alert from "@mui/material/Alert";

import { useForm, FormProvider } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod/dist/zod.js";
import { useRegisterForm } from "@/Hooks/useRegisterForm";
import type { RegisterFormData } from "@/Validation/register";
import { useTranslation } from "react-i18next";
import { usePost } from "@/Hooks/UseApi";
import { setAuthState } from "@/Features/Auth/authSlice";
import { useDispatch } from "react-redux";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import type { AuthResponse } from "@/Types/User";
import { useEffect, useRef } from "react";
import { FormTextField } from "@/Components/inputs/forms/FormTextField";
import { typographyLevels } from "@/Utils/Theme/Palette";
import { useSetupState } from "@/Hooks/useSetupState";

interface RegisterPayload {
	user: Omit<RegisterFormData, "confirm" | "setupToken">;
	token?: string;
	setupToken?: string;
}

interface InviteVerifyResponse {
	email: string;
}

const RegisterPage = () => {
	const { t } = useTranslation();
	const { schema, defaults } = useRegisterForm();
	const { post, loading } = usePost<RegisterPayload, AuthResponse>();
	const dispatch = useDispatch();
	const navigate = useNavigate();
	const { token } = useParams<{ token?: string }>();

	const { post: verifyToken } = usePost<{ token: string }, InviteVerifyResponse>();
	const hasVerified = useRef(false);

	const { setupState, error: setupStateError, refetch } = useSetupState();

	const form = useForm<RegisterFormData>({
		resolver: zodResolver(schema),
		defaultValues: defaults,
	});
	const { handleSubmit, setError, reset } = form;

	useEffect(() => {
		if (!token || hasVerified.current) return;
		hasVerified.current = true;

		verifyToken("/invite/verify", { token }).then((result) => {
			if (result?.success && result?.data) {
				reset({
					...defaults,
					email: result.data.email ?? "",
				});
			} else {
				navigate("/register", { replace: true });
			}
		});
	}, [token, defaults, navigate, reset, verifyToken]);

	if (!token && setupState?.superAdminExists) {
		return (
			<Navigate
				to="/login"
				replace
			/>
		);
	}

	if (!token && !setupState) {
		return (
			<BaseAuthPage
				title={t("pages.auth.register.title")}
				subtitle={t("pages.auth.register.subtitle")}
			>
				{setupStateError && (
					<Alert severity="error">
						{t("components.offlineBanner.serverUnreachable")}
					</Alert>
				)}
			</BaseAuthPage>
		);
	}

	const onSubmit = async (data: RegisterFormData) => {
		if (loading) return;

		const { confirm: _confirm, setupToken, ...userData } = data;
		const payload: RegisterPayload = { user: userData };
		if (token) {
			payload.token = token;
		} else {
			payload.setupToken = setupToken;
		}
		const result = await post("/auth/register", payload);

		if (result?.success) {
			refetch();
			dispatch(setAuthState(result));
			navigate("/dashboard");
		} else if (result?.msg) {
			if (result.msg.toLowerCase().includes("email")) {
				setError("email", { message: result.msg });
			}
		}
	};

	return (
		<FormProvider {...form}>
			<BaseAuthPage
				component="form"
				onSubmit={handleSubmit(onSubmit)}
				title={t("pages.auth.register.title")}
				subtitle={t("pages.auth.register.subtitle")}
			>
				{!token && (
					<Alert
						severity="info"
						icon={false}
						sx={(theme) => ({
							fontSize: typographyLevels.m,
							lineHeight: 1.55,
							color: theme.palette.text.secondary,
							backgroundColor: theme.palette.action.hover,
							border: `1px solid ${theme.palette.divider}`,
							borderRadius: theme.shape.borderRadius,
							"& .MuiAlert-message": { padding: 0 },
						})}
					>
						{t("pages.auth.register.setupNotice")}
					</Alert>
				)}
				{!token && setupState?.setupTokenRequired && (
					<FormTextField
						name="setupToken"
						fieldLabel={t("pages.auth.register.form.option.setupToken.label")}
						placeholder={t("pages.auth.register.form.option.setupToken.placeholder")}
					/>
				)}
				<FormTextField
					name="firstName"
					fieldLabel={t("common.form.name.option.firstName.label")}
					placeholder={t("common.form.name.option.firstName.placeholder")}
				/>
				<FormTextField
					name="lastName"
					fieldLabel={t("common.form.name.option.lastName.label")}
					placeholder={t("common.form.name.option.lastName.placeholder")}
				/>
				<FormTextField
					name="email"
					disabled={!!token}
					fieldLabel={t("common.form.email.option.email.label")}
					placeholder={t("common.form.email.option.email.placeholder")}
				/>

				<FormTextField
					name="password"
					type="password"
					fieldLabel={t("pages.auth.common.form.option.password.label")}
					placeholder={t("pages.auth.common.form.option.password.placeholder")}
				/>

				<FormTextField
					name="confirm"
					type="password"
					fieldLabel={t("pages.auth.common.form.option.confirmPassword.label")}
					placeholder={t("pages.auth.common.form.option.password.placeholder")}
				/>

				<Button
					variant="contained"
					type="submit"
					loading={loading}
				>
					{t("pages.auth.register.submit")}
				</Button>
			</BaseAuthPage>
		</FormProvider>
	);
};

export default RegisterPage;
