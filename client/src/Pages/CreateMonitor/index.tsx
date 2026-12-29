import { useMemo, useRef, useState } from "react";
import { useEffect } from "react";
import { logger } from "@/Utils/logger";
import { ALL_HTTP_STATUS_CODES } from "@/Utils/statusCode";
import { useParams, useLocation, useNavigate } from "react-router";
import { useForm, useFieldArray, FormProvider } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTheme } from "@mui/material";
import Alert from "@mui/material/Alert";
import Stack from "@mui/material/Stack";
import { Trans, useTranslation } from "react-i18next";
import Typography from "@mui/material/Typography";
import Link from "@mui/material/Link";
import { Trash2 } from "lucide-react";
import { HeaderDeleteControls } from "@/Components/monitors";
import { GeoContinents } from "@/Types/GeoCheck";

import Box from "@mui/material/Box";
import {
	BasePage,
	ColoredLabel,
	ConfigBox,
	Icon,
	NoticeBanner,
	StepProgress,
} from "@/Components/design-elements";
import { Button, Dialog, IconButton } from "@/Components/inputs";
import { LAYOUT } from "@/Utils/Theme/constants";
import { useGet, usePost, usePatch, useDelete } from "@/Hooks/UseApi";
import { useMonitorForm, getMonitorDefaults } from "@/Hooks/useMonitorForm";
import {
	type Monitor,
	type MonitorType,
	type GamesMap,
	type HttpMethod,
	supportsGeoCheck,
	DefaultPageSpeedStrategy,
	DefaultHttpMethod,
	HttpMethods,
	SelectableMonitorTypes,
	monitorTypeLabelKey,
	PageSpeedStrategies,
	DnsRecordTypes,
	MonitorIntervalOptions,
	HeartbeatIntervalOptions,
	MIN_MONITOR_INTERVAL_MS,
	MONITOR_HEADERS_MAX,
	DefaultMonitorMatchMethod,
	MonitorMatchMethods,
	GeoCheckIntervalOptions,
	ProxyModes,
	type ProxyMode,
} from "@/Types/Monitor";
import type { Notification } from "@/Types/Notification";
import type { Tag } from "@/Types/Tag";
import type { AppSettingsResponse } from "@/Types/Settings";
import type { Group } from "@/Types/Group";
import {
	stepFieldsFor,
	monitorStepCount,
	isCaptureDockerUrl,
	isDockerTlsUrl,
	isDockerTcpUrl,
	usesDockerTls,
	type MonitorFormData,
} from "@/Validation/monitor";
import { FormNumberField } from "@/Components/inputs/forms/FormNumberField";
import { FormTextField } from "@/Components/inputs/forms/FormTextField";
import { FormSecretField } from "@/Components/inputs/forms/FormSecretField";
import { FormRadioGroup } from "@/Components/inputs/forms/FormRadioGroupField";
import { FormMultiSelectField } from "@/Components/inputs/forms/FormMultiSelectField";
import { FormSelectField } from "@/Components/inputs/forms/FormSelectField";
import {
	FormAutocompleteField,
	type AutocompleteOption,
} from "@/Components/inputs/forms/FormAutoCompleteField";
import { FormSliderField } from "@/Components/inputs/forms/FormSliderField";
import { FormSwitchField } from "@/Components/inputs/forms/FormSwitchField";
import type { ProxyResponse } from "@/Types/Proxy";
import { formatDuration } from "@/Utils/TimeUtils";
import { toHeartbeatSlug } from "@/Utils/heartbeat";

const httpMethodOptions = HttpMethods.map((method) => ({
	value: method,
	label: method,
}));

const PEM_FIELD_ROWS = 6;

const withoutHeaderKeys = (data: MonitorFormData): MonitorFormData => {
	if (!("headerKeys" in data)) return data;
	return { ...data, headerKeys: undefined };
};

interface IntervalOption extends AutocompleteOption {
	id: number;
}

const INTERVAL_UNIT_MULTIPLIERS = [1000, 60000, 3600000, 86400000] as const;

const toIntervalOption = (
	intervalMs: number,
	locale: string | undefined
): IntervalOption => ({
	id: intervalMs,
	name: formatDuration(intervalMs, { long: true, locale }),
});

const filterIntervalOptions = (
	options: IntervalOption[],
	inputValue: string,
	locale: string | undefined
): IntervalOption[] => {
	const input = inputValue.trim();
	if (input === "" || options.some((option) => option.name === input)) {
		return options;
	}

	const amount = Number(input);
	if (!Number.isFinite(amount) || amount <= 0) {
		return [];
	}

	return INTERVAL_UNIT_MULTIPLIERS.map((multiplier) => amount * multiplier)
		.filter(Number.isSafeInteger)
		.map((ms) => toIntervalOption(ms, locale));
};

interface GeneralSettingsConfig {
	urlLabel: string;
	urlPlaceholder: string;
	urlHelperText?: string;
	namePlaceholder: string;
	showUrl: boolean;
	showProxy: boolean;
	showPort: boolean;
	showGameSelect: boolean;
	showSecret: boolean;
	showGrpcServiceName: boolean;
	showIgnoreTls: boolean;
	showStrategy: boolean;
	showDnsServer: boolean;
	showDnsRecordType: boolean;
}

const getGeneralSettingsConfig = (
	type: MonitorType,
	t: (key: string) => string
): GeneralSettingsConfig => {
	const configs: Record<string, GeneralSettingsConfig> = {
		http: {
			urlLabel: t("pages.createMonitor.form.general.option.url.label"),
			urlPlaceholder: t("pages.createMonitor.form.general.option.url.placeholder"),
			namePlaceholder: t("pages.createMonitor.form.general.option.name.placeholder"),
			showUrl: true,
			showProxy: true,
			showPort: false,
			showGameSelect: false,
			showSecret: false,
			showGrpcServiceName: false,
			showIgnoreTls: false,
			showStrategy: false,
			showDnsServer: false,
			showDnsRecordType: false,
		},
		ping: {
			urlLabel: t("pages.createMonitor.form.general.option.host.label"),
			urlPlaceholder: t("pages.createMonitor.form.general.option.host.placeholder"),
			namePlaceholder: t("pages.createMonitor.form.general.option.name.placeholder"),
			showUrl: true,
			showProxy: false,
			showPort: false,
			showGameSelect: false,
			showSecret: false,
			showGrpcServiceName: false,
			showIgnoreTls: false,
			showStrategy: false,
			showDnsServer: false,
			showDnsRecordType: false,
		},
		docker: {
			urlLabel: t("pages.createMonitor.form.general.option.dockerHost.label"),
			urlPlaceholder: t("pages.createMonitor.form.general.option.dockerHost.placeholder"),
			namePlaceholder: t("pages.createMonitor.form.general.option.name.placeholder"),
			showUrl: true,
			showProxy: false,
			showPort: false,
			showGameSelect: false,
			showSecret: false,
			showGrpcServiceName: false,
			showIgnoreTls: false,
			showStrategy: false,
			showDnsServer: false,
			showDnsRecordType: false,
		},
		port: {
			urlLabel: t("pages.createMonitor.form.general.option.url.label"),
			urlPlaceholder: t("pages.createMonitor.form.general.option.url.placeholder"),
			namePlaceholder: t("pages.createMonitor.form.general.option.name.placeholder"),
			showUrl: true,
			showProxy: false,
			showPort: true,
			showGameSelect: false,
			showSecret: false,
			showGrpcServiceName: false,
			showIgnoreTls: false,
			showStrategy: false,
			showDnsServer: false,
			showDnsRecordType: false,
		},
		game: {
			urlLabel: t("pages.createMonitor.form.general.option.url.label"),
			urlPlaceholder: t("pages.createMonitor.form.general.option.url.placeholder"),
			namePlaceholder: t("pages.createMonitor.form.general.option.name.placeholder"),
			showUrl: true,
			showProxy: false,
			showPort: true,
			showGameSelect: true,
			showSecret: false,
			showGrpcServiceName: false,
			showIgnoreTls: false,
			showStrategy: false,
			showDnsServer: false,
			showDnsRecordType: false,
		},
		grpc: {
			urlLabel: t("pages.createMonitor.form.general.option.host.label"),
			urlPlaceholder: t("pages.createMonitor.form.general.option.grpcHost.placeholder"),
			urlHelperText: t("pages.createMonitor.form.general.option.grpcHost.hint"),
			namePlaceholder: t("pages.createMonitor.form.general.option.name.placeholder"),
			showUrl: true,
			showProxy: false,
			showPort: true,
			showGameSelect: false,
			showSecret: false,
			showGrpcServiceName: true,
			showIgnoreTls: true,
			showStrategy: false,
			showDnsServer: false,
			showDnsRecordType: false,
		},
		pagespeed: {
			urlLabel: t("pages.createMonitor.form.general.option.url.label"),
			urlPlaceholder: t("pages.createMonitor.form.general.option.url.placeholder"),
			namePlaceholder: t("pages.createMonitor.form.general.option.name.placeholder"),
			showUrl: true,
			showProxy: false,
			showPort: false,
			showGameSelect: false,
			showSecret: false,
			showGrpcServiceName: false,
			showIgnoreTls: false,
			showStrategy: true,
			showDnsServer: false,
			showDnsRecordType: false,
		},
		hardware: {
			urlLabel: t("pages.createMonitor.form.general.option.captureUrl.label"),
			urlPlaceholder: t("pages.createMonitor.form.general.option.captureUrl.placeholder"),
			namePlaceholder: t("pages.createMonitor.form.general.option.name.placeholder"),
			showUrl: true,
			showProxy: false,
			showPort: false,
			showGameSelect: false,
			showSecret: true,
			showGrpcServiceName: false,
			showIgnoreTls: false,
			showStrategy: false,
			showDnsServer: false,
			showDnsRecordType: false,
		},
		websocket: {
			urlLabel: t("pages.createMonitor.form.general.option.wsUrl.label"),
			urlPlaceholder: t("pages.createMonitor.form.general.option.wsUrl.placeholder"),
			namePlaceholder: t("pages.createMonitor.form.general.option.name.placeholder"),
			showUrl: true,
			showProxy: false,
			showPort: false,
			showGameSelect: false,
			showSecret: false,
			showGrpcServiceName: false,
			showIgnoreTls: true,
			showStrategy: false,
			showDnsServer: false,
			showDnsRecordType: false,
		},
		dns: {
			urlLabel: t("pages.createMonitor.form.general.option.url.label"),
			urlPlaceholder: t("pages.createMonitor.form.general.option.url.placeholder"),
			namePlaceholder: t("pages.createMonitor.form.general.option.name.placeholder"),
			showUrl: true,
			showProxy: false,
			showPort: false,
			showGameSelect: false,
			showSecret: false,
			showGrpcServiceName: false,
			showIgnoreTls: false,
			showStrategy: false,
			showDnsServer: true,
			showDnsRecordType: true,
		},
		heartbeat: {
			urlLabel: "",
			urlPlaceholder: "",
			namePlaceholder: t("pages.createMonitor.form.general.option.name.placeholder"),
			showUrl: false,
			showProxy: false,
			showPort: false,
			showGameSelect: false,
			showSecret: false,
			showGrpcServiceName: false,
			showIgnoreTls: false,
			showStrategy: false,
			showDnsServer: false,
			showDnsRecordType: false,
		},
	};
	return configs[type] || configs.http;
};

const CreateMonitorPage = () => {
	const theme = useTheme();
	const { t, i18n } = useTranslation();
	const { monitorId } = useParams();
	const location = useLocation();
	const navigate = useNavigate();
	const isEditMode = Boolean(monitorId);

	// Extract page type from URL path (e.g., /pagespeed/create -> pagespeed)
	const pageType = useMemo(() => {
		const pathSegments = location.pathname.split("/").filter(Boolean);
		const firstSegment = pathSegments[0];
		if (firstSegment === "pagespeed") return "pagespeed";
		if (firstSegment === "infrastructure") return "hardware";
		if (firstSegment === "docker") return "docker";
		return "uptime";
	}, [location.pathname]);

	const showTypeSelector = pageType === "uptime" && !isEditMode;
	const defaultType: MonitorType =
		pageType === "pagespeed"
			? "pagespeed"
			: pageType === "hardware"
				? "hardware"
				: pageType === "docker"
					? "docker"
					: "http";

	const { data: existingMonitor, refetch: refetchMonitor } = useGet<Monitor>(
		isEditMode ? `/monitors/${monitorId}` : null
	);

	const { data: notifications } = useGet<Notification[]>("/notifications/team");
	const { data: games } = useGet<GamesMap>("/monitors/games");
	const { data: tags } = useGet<Tag[]>("/tags/team");
	const { data: groups } = useGet<Group[]>("/groups/team");
	const { data: proxies } = useGet<ProxyResponse[]>("/proxies/team");
	const { data: appSettings } = useGet<AppSettingsResponse>("/settings");

	const { schema, defaults } = useMonitorForm({
		data: existingMonitor ?? null,
		defaultType,
	});

	const form = useForm<MonitorFormData>({
		resolver: zodResolver(schema),
		defaultValues: defaults,
	});
	const { watch, handleSubmit, clearErrors, trigger, reset, setValue, formState } = form;
	const {
		fields: headerFields,
		append: appendHeader,
		remove: removeHeader,
	} = useFieldArray({ control: form.control, name: "headers" });
	const storedHeaderKeys = new Set(
		(existingMonitor?.headerKeys ?? []).map((key) => key.toLowerCase())
	);
	const isStoredHeader = (key: string) => storedHeaderKeys.has(key.toLowerCase());

	useEffect(() => {
		reset(defaults);
	}, [defaults, reset]);

	// Multi-step wizard on every create flow; edit mode keeps the flat form
	// where showStep() is always true.
	const [currentStep, setCurrentStep] = useState(0);
	const showStep = (step: number) => isEditMode || currentStep === step;

	const watchedType = watch("type") as MonitorType;
	const watchedUrl = watch("url") as string;
	const isCaptureDocker = watchedType === "docker" && isCaptureDockerUrl(watchedUrl);
	const isPlaintextGrpc = watchedType === "grpc" && !watchedUrl.startsWith("https://");
	const watchedDockerTlsEnabled =
		(watch("dockerTlsEnabled") as boolean | undefined) ?? true;
	const showDockerTlsFields = usesDockerTls(watchedUrl, watchedDockerTlsEnabled);
	const watchedMethod = watch("method") as HttpMethod | undefined;
	const watchedProxyMode = watch("proxyMode") as ProxyMode | undefined;
	const watchedUseAdvancedMatching = watch("useAdvancedMatching") as boolean;
	const watchGeoCheckEnabled = watch("geoCheckEnabled") as boolean;
	const watchedInterval = watch("interval");
	const isHeartbeat = watchedType === "heartbeat";
	const watchedName = watch("name") as string;
	const watchedSlug = watch("heartbeatSlug") as string | undefined;

	// Create mode: the slug follows the name until the user edits it to something else
	const autoSlugRef = useRef("");
	useEffect(() => {
		if (!isHeartbeat || isEditMode) return;
		const current = watchedSlug ?? "";
		if (current !== "" && current !== autoSlugRef.current) return;
		const next = watchedName?.trim() ? toHeartbeatSlug(watchedName) : "";
		autoSlugRef.current = next;
		if (next !== current)
			setValue("heartbeatSlug", next, { shouldValidate: next !== "" });
	}, [isHeartbeat, isEditMode, watchedName, watchedSlug, setValue]);

	// Steps without an advanced section drop it, so the last step is the form's.
	const totalSteps = monitorStepCount(watchedType);

	const handleNext = async () => {
		const isValid = await trigger(stepFieldsFor(watchedType, currentStep));
		if (isValid) {
			setCurrentStep((step) => step + 1);
		}
	};

	const isWizardStep = !isEditMode && currentStep < totalSteps - 1;

	const handleBack = () => setCurrentStep((step) => step - 1);

	// Reset the form when the monitor type changes so stale type-specific fields
	// can't produce an invalid monitor. Type can only be changed on step 0.
	useEffect(() => {
		if (showTypeSelector) {
			reset(getMonitorDefaults(watchedType));
		} else {
			clearErrors();
		}
	}, [watchedType, showTypeSelector, reset, clearErrors]);

	// The logs switch is hidden for Capture hosts, so a value left over from a socket host must not be submitted.
	useEffect(() => {
		if (isCaptureDocker) {
			setValue("dockerLogsEnabled", false);
		}
	}, [isCaptureDocker, setValue]);

	const generalSettingsConfig = useMemo(
		() => getGeneralSettingsConfig(watchedType, t),
		[watchedType, t]
	);

	const pemInputSx = { fontFamily: theme.typography.fontFamilyMonospace };

	const { post, loading: isCreating } = usePost<MonitorFormData, Monitor>();
	const { patch, loading: isUpdating } = usePatch<MonitorFormData, Monitor>();
	const isSubmitting = isCreating || isUpdating;
	// Delete functionality
	const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
	const { deleteFn, loading: isDeleting } = useDelete();

	const handleDeleteClick = () => {
		setIsDeleteDialogOpen(true);
	};

	const handleDeleteConfirm = async () => {
		if (!monitorId) return;
		await deleteFn(`/monitors/${monitorId}`);
		setIsDeleteDialogOpen(false);
		// Navigate based on page type
		if (pageType === "pagespeed") {
			navigate("/pagespeed");
		} else if (pageType === "hardware") {
			navigate("/infrastructure");
		} else {
			navigate("/uptime");
		}
	};

	const handleDeleteCancel = () => {
		setIsDeleteDialogOpen(false);
	};

	const onSubmit = async (formData: MonitorFormData) => {
		const data =
			formData.type === "docker" && !isDockerTcpUrl(formData.url)
				? { ...formData, dockerTlsEnabled: true }
				: formData;
		let result;
		if (isEditMode && monitorId) {
			result = await patch(`/monitors/${monitorId}`, withoutHeaderKeys(data));
		} else {
			result = await post("/monitors", withoutHeaderKeys(data));
		}

		if (result?.success) {
			if (!isEditMode && data.type === "heartbeat") {
				navigate(`/uptime/${result.data.id}`);
			} else if (pageType === "pagespeed") {
				navigate("/pagespeed");
			} else if (pageType === "hardware") {
				navigate("/infrastructure");
			} else if (pageType === "docker") {
				navigate("/docker");
			} else {
				navigate("/uptime");
			}
		}
	};

	const onError = (errors: unknown) => {
		logger.debug("Monitor creation validation errors", errors);
	};

	const handleFormSubmit = isWizardStep
		? (event: React.FormEvent) => {
				event.preventDefault();
				void handleNext();
			}
		: handleSubmit(onSubmit, onError);

	const notificationOptions = useMemo(() => {
		return (notifications ?? []).map((n) => ({
			...n,
			name: n.notificationName,
		}));
	}, [notifications]);

	const locationOptions = useMemo(
		() =>
			GeoContinents.map((continent) => ({
				id: continent,
				name: t(
					`pages.createMonitor.form.geoChecks.option.locations.options.${continent}`
				),
			})),
		[t]
	);

	const typeOptions = useMemo(
		() =>
			SelectableMonitorTypes.map((type) => ({
				value: type,
				label: t(`pages.common.monitors.monitorTypes.${monitorTypeLabelKey[type]}`),
				description: t(
					`pages.createMonitor.form.type.${monitorTypeLabelKey[type]}Description`
				),
			})),
		[t]
	);

	const strategyOptions = useMemo(
		() =>
			PageSpeedStrategies.map((strategy) => ({
				value: strategy,
				label: t(`pages.createMonitor.form.general.option.strategy.${strategy}`),
			})),
		[t]
	);

	const gameOptions = useMemo(
		() => [
			{
				value: "",
				label: t("pages.createMonitor.form.general.option.game.placeholder"),
			},
			...Object.entries(games ?? {}).map(([key, game]) => ({
				value: key,
				label: game.name,
			})),
		],
		[games, t]
	);

	const dnsRecordTypeOptions = useMemo(
		() =>
			DnsRecordTypes.map((recordType) => ({
				value: recordType,
				label: t(
					`pages.createMonitor.form.general.option.dnsRecordType.value.${recordType}`
				),
			})),
		[t]
	);

	const intervalOptions = useMemo(() => {
		const presets: readonly { value: number }[] = isHeartbeat
			? HeartbeatIntervalOptions
			: MonitorIntervalOptions;
		const options = presets.map(({ value }) =>
			toIntervalOption(value, i18n.resolvedLanguage)
		);
		if (
			typeof watchedInterval === "number" &&
			!options.some((option) => option.id === watchedInterval)
		) {
			options.push(toIntervalOption(watchedInterval, i18n.resolvedLanguage));
		}
		return options;
	}, [isHeartbeat, watchedInterval, i18n.resolvedLanguage]);

	const matchMethodOptions = useMemo(
		() =>
			MonitorMatchMethods.map((method) => ({
				value: method,
				label: t(`pages.createMonitor.form.advanced.option.matchMethod.${method}`),
			})),
		[t]
	);

	const geoCheckIntervalOptions = useMemo(
		() =>
			GeoCheckIntervalOptions.map((option) => ({
				value: option.value,
				label: t(
					`pages.createMonitor.form.geoChecks.option.interval.value.${option.labelKey}`
				),
			})),
		[t]
	);
	const globalProxyName = appSettings?.globalProxy?.name;

	const proxyModeOptions = useMemo(
		() =>
			ProxyModes.map((mode) => {
				const key =
					mode === "inherit"
						? globalProxyName
							? "inheritGlobal"
							: "inheritDirect"
						: mode;
				return {
					value: mode,
					label: t(`pages.createMonitor.form.general.option.proxyMode.value.${key}`, {
						name: globalProxyName,
					}),
					description: t(
						`pages.createMonitor.form.general.option.proxyMode.description.${key}`
					),
				};
			}),
		[t, globalProxyName]
	);

	const proxyOptions = useMemo(
		() =>
			(proxies ?? []).map((proxy) => ({
				value: proxy.id,
				label: `${proxy.name} (${proxy.host}:${proxy.port})`,
			})),
		[proxies]
	);

	return (
		<FormProvider {...form}>
			<BasePage
				component="form"
				onSubmit={handleFormSubmit}
			>
				<HeaderDeleteControls
					monitor={existingMonitor}
					isAdmin={true}
					refetch={refetchMonitor}
					onDelete={handleDeleteClick}
				/>
				{!isEditMode && (
					<StepProgress
						steps={totalSteps}
						current={currentStep}
					/>
				)}
				{/* Monitor Type Selection - only shown for uptime monitors */}
				{showTypeSelector && showStep(0) && (
					<ConfigBox
						title={t("pages.createMonitor.form.type.title")}
						subtitle={t("pages.createMonitor.form.type.description")}
						rightContent={
							<FormRadioGroup
								name={"type"}
								options={typeOptions}
							/>
						}
					/>
				)}
				{showStep(0) && (
					<ConfigBox
						title={t("pages.createMonitor.form.general.title")}
						subtitle={
							<Trans
								i18nKey={`pages.createMonitor.form.general.description.${watchedType}`}
								components={{
									gamedigLink: (
										<Link
											href="https://github.com/gamedig/node-gamedig/blob/master/GAMES_LIST.md"
											target="_blank"
											rel="noopener noreferrer"
										/>
									),
								}}
							/>
						}
						leftContent={
							isHeartbeat && (
								<NoticeBanner>
									<Trans
										i18nKey="pages.createMonitor.form.general.heartbeatAutoCreate"
										components={{
											code: (
												<Box
													component="code"
													fontFamily={theme.typography.fontFamilyMonospace}
													whiteSpace="nowrap"
												/>
											),
										}}
									/>
								</NoticeBanner>
							)
						}
						rightContent={
							<Stack spacing={theme.spacing(LAYOUT.MD)}>
								<FormTextField
									name="name"
									fieldLabel={t("pages.createMonitor.form.general.option.name.label")}
									placeholder={generalSettingsConfig.namePlaceholder}
								/>
								{isHeartbeat && (
									<FormTextField
										name="heartbeatSlug"
										fieldLabel={t("pages.createMonitor.form.heartbeatSlug.label")}
										placeholder="nightly-backup"
										helperText={t("pages.createMonitor.form.heartbeatSlug.hint")}
									/>
								)}
								{isHeartbeat &&
									isEditMode &&
									"heartbeatSlug" in formState.dirtyFields && (
										<Alert
											severity="warning"
											sx={{ alignItems: "center" }}
										>
											{t("pages.createMonitor.form.heartbeatSlug.editAlert")}
										</Alert>
									)}
								{/* URL/Host/Container field - not shown for hardware */}
								{generalSettingsConfig.showUrl && (
									<FormTextField
										name="url"
										fieldLabel={generalSettingsConfig.urlLabel}
										placeholder={generalSettingsConfig.urlPlaceholder}
										helperText={generalSettingsConfig.urlHelperText}
									/>
								)}
								{isEditMode && formState.dirtyFields.url && (
									<Alert
										severity="warning"
										sx={{ alignItems: "center" }}
									>
										{t("pages.createMonitor.form.general.url.alert")}
									</Alert>
								)}
								{/* Proxy fields - only shown for HTTP */}
								{generalSettingsConfig.showProxy && (
									<>
										<FormRadioGroup
											name="proxyMode"
											options={proxyModeOptions}
											fieldLabel={t(
												"pages.createMonitor.form.general.option.proxyMode.label"
											)}
										/>
										{watchedProxyMode === "custom" && (
											<FormSelectField
												name="proxyId"
												fieldLabel={t(
													"pages.createMonitor.form.general.option.proxy.label"
												)}
												options={proxyOptions}
											/>
										)}
									</>
								)}

								{/* Strategy field - only for pagespeed type */}
								{generalSettingsConfig.showStrategy && (
									<FormSelectField
										name="strategy"
										fieldLabel={t(
											"pages.createMonitor.form.general.option.strategy.label"
										)}
										options={strategyOptions}
										fallbackValue={DefaultPageSpeedStrategy}
									/>
								)}

								{/* Port field - only for port and game types */}
								{generalSettingsConfig.showPort && (
									<FormNumberField
										name={"port"}
										fieldLabel={t("pages.createMonitor.form.general.option.port.label")}
										placeholder={t(
											"pages.createMonitor.form.general.option.port.placeholder"
										)}
									/>
								)}

								{/* Game select - only for game type */}
								{generalSettingsConfig.showGameSelect && (
									<FormSelectField
										name="gameId"
										fieldLabel={t("pages.createMonitor.form.general.option.game.label")}
										options={gameOptions}
									/>
								)}

								{/* gRPC Service Name field - only for grpc type */}
								{generalSettingsConfig.showGrpcServiceName && (
									<FormTextField
										name="grpcServiceName"
										fieldLabel={t(
											"pages.createMonitor.form.general.option.grpcServiceName.label"
										)}
										placeholder={t(
											"pages.createMonitor.form.general.option.grpcServiceName.placeholder"
										)}
									/>
								)}

								{/* Capture API secret - used by hardware and Capture-backed Docker monitors */}
								{(generalSettingsConfig.showSecret || isCaptureDocker) && (
									<FormSecretField
										name="secret"
										isSet={existingMonitor?.secretSet ?? false}
										fieldLabel={t("pages.createMonitor.form.general.option.secret.label")}
										placeholder={t(
											"pages.createMonitor.form.general.option.secret.placeholder"
										)}
									/>
								)}
								{isCaptureDocker ||
									(watchedType === "hardware" && (
										<FormSwitchField
											name="ignoreTlsErrors"
											label={t("pages.createMonitor.form.ignoreTls.option.tls.label")}
										/>
									))}
								{generalSettingsConfig.showDnsServer && (
									<FormTextField
										name="dnsServer"
										fieldLabel={t(
											"pages.createMonitor.form.general.option.dnsServer.label"
										)}
										placeholder={t(
											"pages.createMonitor.form.general.option.dnsServer.placeholder"
										)}
									/>
								)}
								{generalSettingsConfig.showDnsRecordType && (
									<FormSelectField
										name="dnsRecordType"
										fieldLabel={t(
											"pages.createMonitor.form.general.option.dnsRecordType.label"
										)}
										options={dnsRecordTypeOptions}
									/>
								)}
							</Stack>
						}
					/>
				)}
				{showStep(0) && watchedType === "docker" && isDockerTlsUrl(watchedUrl) && (
					<ConfigBox
						title={t("pages.createMonitor.form.dockerTls.title")}
						subtitle={t("pages.createMonitor.form.dockerTls.description")}
						rightContent={
							<Stack spacing={theme.spacing(LAYOUT.MD)}>
								{isDockerTcpUrl(watchedUrl) && (
									<FormSwitchField
										name="dockerTlsEnabled"
										label={t("pages.createMonitor.form.dockerTls.option.useTls.label")}
									/>
								)}
								{!showDockerTlsFields && (
									<Alert
										severity="warning"
										sx={{ alignItems: "center" }}
									>
										{t("pages.createMonitor.form.dockerTls.option.useTls.plainWarning")}
									</Alert>
								)}
								{showDockerTlsFields && (
									<>
										<FormTextField
											name="dockerTlsCa"
											multiline
											rows={PEM_FIELD_ROWS}
											fieldLabel={t("pages.createMonitor.form.dockerTls.option.ca.label")}
											placeholder={t(
												"pages.createMonitor.form.dockerTls.option.ca.placeholder"
											)}
											slotProps={{ input: { sx: pemInputSx } }}
										/>
										<FormTextField
											name="dockerTlsCert"
											multiline
											rows={PEM_FIELD_ROWS}
											fieldLabel={t(
												"pages.createMonitor.form.dockerTls.option.cert.label"
											)}
											placeholder={t(
												"pages.createMonitor.form.dockerTls.option.cert.placeholder"
											)}
											slotProps={{ input: { sx: pemInputSx } }}
										/>
										<FormSecretField
											name="dockerTlsKey"
											fieldLabel={t(
												"pages.createMonitor.form.dockerTls.option.key.label"
											)}
											placeholder={t(
												"pages.createMonitor.form.dockerTls.option.key.placeholder"
											)}
											isSet={existingMonitor?.dockerTlsKeySet ?? false}
											multiline
											rows={PEM_FIELD_ROWS}
										/>
										<FormSwitchField
											name="ignoreTlsErrors"
											label={t(
												"pages.createMonitor.form.dockerTls.option.ignoreTls.label"
											)}
										/>
										<Typography
											component="span"
											color={theme.palette.text.secondary}
											sx={{ opacity: 0.8 }}
										>
											{t(
												"pages.createMonitor.form.dockerTls.option.ignoreTls.description"
											)}
										</Typography>
									</>
								)}
							</Stack>
						}
					/>
				)}
				{showStep(1) && (
					<ConfigBox
						title={t(
							isHeartbeat
								? "pages.createMonitor.form.frequency.heartbeat.title"
								: "pages.createMonitor.form.frequency.title"
						)}
						subtitle={t(
							isHeartbeat
								? "pages.createMonitor.form.frequency.heartbeat.description"
								: "pages.createMonitor.form.frequency.description"
						)}
						rightContent={
							<Stack spacing={theme.spacing(LAYOUT.MD)}>
								<FormAutocompleteField
									name="interval"
									fieldLabel={t(
										isHeartbeat
											? "pages.createMonitor.form.frequency.heartbeat.label"
											: "pages.createMonitor.form.frequency.option.frequency.label"
									)}
									options={intervalOptions}
									filterOptions={(options, { inputValue }) =>
										filterIntervalOptions(options, inputValue, i18n.resolvedLanguage)
									}
									getOptionDisabled={(option) => option.id < MIN_MONITOR_INTERVAL_MS}
									disableClearable
								/>
								<Typography
									component="span"
									color={theme.palette.text.secondary}
									sx={{ opacity: 0.8 }}
								>
									{t("pages.createMonitor.form.frequency.customHint")}
								</Typography>
								{isHeartbeat && (
									<Typography
										component="span"
										color={theme.palette.text.secondary}
										sx={{ opacity: 0.8 }}
									>
										{t("pages.createMonitor.form.frequency.heartbeat.hint")}
									</Typography>
								)}
							</Stack>
						}
					/>
				)}
				{/* Alert Thresholds - only for hardware type */}
				{watchedType === "hardware" && showStep(1) && (
					<ConfigBox
						title={t("pages.createMonitor.form.thresholds.title")}
						subtitle={t("pages.createMonitor.form.thresholds.description")}
						rightContent={
							<Stack spacing={theme.spacing(LAYOUT.MD)}>
								<FormSliderField
									name="cpuAlertThreshold"
									fieldLabel={t(
										"pages.createMonitor.form.thresholds.option.cpuThreshold.label"
									)}
									min={0}
									max={100}
									step={1}
									valueLabelDisplay="auto"
									valueLabelFormat={(value) => `${value}%`}
								/>
								<FormSliderField
									name="memoryAlertThreshold"
									fieldLabel={t(
										"pages.createMonitor.form.thresholds.option.memoryThreshold.label"
									)}
									min={0}
									max={100}
									step={1}
									valueLabelDisplay="auto"
									valueLabelFormat={(value) => `${value}%`}
								/>
								<FormSliderField
									name="diskAlertThreshold"
									fieldLabel={t(
										"pages.createMonitor.form.thresholds.option.diskThreshold.label"
									)}
									min={0}
									max={100}
									step={1}
									valueLabelDisplay="auto"
									valueLabelFormat={(value) => `${value}%`}
								/>
								<FormSliderField
									name="tempAlertThreshold"
									fieldLabel={t(
										"pages.createMonitor.form.thresholds.option.tempThreshold.label"
									)}
									min={0}
									max={100}
									step={1}
									valueLabelDisplay="auto"
									valueLabelFormat={(value) => `${value}°C`}
								/>
							</Stack>
						}
					/>
				)}
				{showStep(1) && !isHeartbeat && (
					<ConfigBox
						title={t("pages.createMonitor.form.incidents.title")}
						subtitle={t("pages.createMonitor.form.incidents.description")}
						rightContent={
							<Stack spacing={theme.spacing(LAYOUT.MD)}>
								<FormSliderField
									name="statusWindowSize"
									fieldLabel={t("pages.createMonitor.form.incidents.option.checks.label")}
									min={1}
									max={25}
									valueLabelDisplay="auto"
								/>
								<FormSliderField
									name="statusWindowThreshold"
									fieldLabel={t(
										"pages.createMonitor.form.incidents.option.percentage.label"
									)}
									min={1}
									max={100}
									valueLabelDisplay="auto"
								/>
							</Stack>
						}
					/>
				)}
				{showStep(1) && (
					<ConfigBox
						title={t("pages.createMonitor.form.notifications.title")}
						subtitle={t("pages.createMonitor.form.notifications.description")}
						rightContent={
							<FormMultiSelectField
								name="notifications"
								options={notificationOptions}
							/>
						}
					/>
				)}
				{showStep(1) && (
					<ConfigBox
						title={t("pages.createMonitor.form.tags.title")}
						subtitle={t("pages.createMonitor.form.tags.description")}
						rightContent={
							<FormMultiSelectField
								name="tags"
								display="chips"
								options={tags ?? []}
								renderRow={(tag) => (
									<Box flexGrow={1}>
										<ColoredLabel
											text={tag.name}
											color={tag.color}
										/>
									</Box>
								)}
								renderOptionContent={(option) => (
									<ColoredLabel
										text={option.name}
										color={option.color}
									/>
								)}
							/>
						}
					/>
				)}
				{showStep(1) && (
					<ConfigBox
						title={t("pages.createMonitor.form.group.title")}
						subtitle={t("pages.createMonitor.form.group.description")}
						rightContent={
							<FormAutocompleteField
								name="groupId"
								options={groups ?? []}
								fieldLabel={t("pages.createMonitor.form.group.option.name.label")}
								placeholder={t("pages.createMonitor.form.group.option.name.placeholder")}
							/>
						}
					/>
				)}
				{showStep(1) && watchedType === "docker" && !isCaptureDocker && (
					<ConfigBox
						title={t("pages.createMonitor.form.dockerLogs.title")}
						subtitle={t("pages.createMonitor.form.dockerLogs.description")}
						rightContent={
							<FormSwitchField
								name="dockerLogsEnabled"
								label={t("pages.createMonitor.form.dockerLogs.option.enabled.label")}
							/>
						}
					/>
				)}
				{showStep(1) && watchedType === "docker" && (
					<ConfigBox
						title={t("pages.createMonitor.form.dockerAlerts.title")}
						subtitle={t("pages.createMonitor.form.dockerAlerts.description")}
						rightContent={
							<Stack gap={theme.spacing(LAYOUT.MD)}>
								<FormSwitchField
									name="dockerAlertOnStopped"
									label={t(
										"pages.createMonitor.form.dockerAlerts.option.onStopped.label"
									)}
								/>
								<FormSwitchField
									name="dockerAlertOnUnhealthy"
									label={t(
										"pages.createMonitor.form.dockerAlerts.option.onUnhealthy.label"
									)}
								/>
							</Stack>
						}
					/>
				)}
				{showStep(2) &&
					(watchedType === "http" ||
						watchedType === "grpc" ||
						watchedType === "websocket") && (
						<ConfigBox
							title={t("pages.createMonitor.form.ignoreTls.title")}
							subtitle={t("pages.createMonitor.form.ignoreTls.description")}
							rightContent={
								<Stack spacing={theme.spacing(LAYOUT.MD)}>
									<FormSwitchField
										name="ignoreTlsErrors"
										label={t("pages.createMonitor.form.ignoreTls.option.tls.label")}
									/>
									{isPlaintextGrpc && (
										<Alert
											severity="warning"
											sx={{ alignItems: "center" }}
										>
											{t("pages.createMonitor.form.ignoreTls.grpcPlainWarning")}
										</Alert>
									)}
								</Stack>
							}
						/>
					)}
				{showStep(2) && watchedType === "http" && (
					<ConfigBox
						title={t("pages.createMonitor.form.advanced.title")}
						subtitle={t("pages.createMonitor.form.advanced.description")}
						rightContent={
							<Stack spacing={theme.spacing(LAYOUT.MD)}>
								<FormSelectField
									name="method"
									fieldLabel={t("pages.createMonitor.form.advanced.option.method.label")}
									fallbackValue={DefaultHttpMethod}
									onValueChange={(value) => {
										// HEAD has no response body, reset advanced matching fields if selected
										if (value === "HEAD") {
											setValue("useAdvancedMatching", false);
											setValue("matchMethod", DefaultMonitorMatchMethod);
											setValue("expectedValue", "");
											setValue("jsonPath", "");
										}
									}}
									options={httpMethodOptions}
								/>
								<Typography
									component="span"
									color={theme.palette.text.secondary}
									sx={{ opacity: 0.8 }}
								>
									{t(
										`pages.createMonitor.form.advanced.option.method.description.${watchedMethod}`
									)}
								</Typography>

								<FormMultiSelectField
									name="customUpCodes"
									display="chips"
									options={ALL_HTTP_STATUS_CODES}
									fieldLabel={t(
										"pages.createMonitor.form.advanced.option.customUpCodes.label"
									)}
									description={t(
										"pages.createMonitor.form.advanced.option.customUpCodes.description"
									)}
								/>

								{watchedMethod !== "HEAD" && (
									<FormSwitchField
										name="useAdvancedMatching"
										label={t(
											"pages.createMonitor.form.advanced.option.advancedMatching.label"
										)}
									/>
								)}
								{watchedUseAdvancedMatching && watchedMethod !== "HEAD" && (
									<Stack spacing={theme.spacing(LAYOUT.MD)}>
										<FormSelectField
											name="matchMethod"
											fieldLabel={t(
												"pages.createMonitor.form.advanced.option.matchMethod.label"
											)}
											fallbackValue={DefaultMonitorMatchMethod}
											options={matchMethodOptions}
										/>

										<FormTextField
											name="expectedValue"
											fieldLabel={t(
												"pages.createMonitor.form.advanced.option.expectedValue.label"
											)}
										/>

										<FormTextField
											name="jsonPath"
											fieldLabel={t(
												"pages.createMonitor.form.advanced.option.jsonPath.label"
											)}
										/>

										<Typography
											component="span"
											color={theme.palette.text.secondary}
											sx={{ opacity: 0.8 }}
										>
											<Trans
												i18nKey="pages.createMonitor.form.advanced.option.jsonPath.description"
												components={{
													jmesLink: (
														<Link
															href="https://jmespath.org/"
															target="_blank"
															rel="noopener noreferrer"
														/>
													),
												}}
											/>
										</Typography>
									</Stack>
								)}
							</Stack>
						}
					/>
				)}

				{showStep(2) && watchedType === "http" && (
					<ConfigBox
						title={t("pages.createMonitor.form.headers.title")}
						subtitle={t("pages.createMonitor.form.headers.description")}
						rightContent={
							<Stack spacing={theme.spacing(LAYOUT.MD)}>
								{headerFields.map((field, index) => (
									<Stack
										key={field.id}
										direction={{ xs: "column", md: "row" }}
										alignItems={{ xs: "stretch", md: "flex-start" }}
										spacing={theme.spacing(LAYOUT.SM)}
									>
										<FormTextField
											name={`headers.${index}.key`}
											placeholder={t(
												"pages.createMonitor.form.headers.option.name.placeholder"
											)}
											slotProps={{
												htmlInput: {
													"aria-label": t(
														"pages.createMonitor.form.headers.option.name.placeholder"
													),
												},
											}}
										/>
										<FormTextField
											name={`headers.${index}.value`}
											placeholder={t(
												isStoredHeader(watch(`headers.${index}.key`) ?? "")
													? "pages.createMonitor.form.headers.option.value.stored"
													: "pages.createMonitor.form.headers.option.value.placeholder"
											)}
											slotProps={{
												htmlInput: {
													"aria-label": t(
														"pages.createMonitor.form.headers.option.value.placeholder"
													),
												},
											}}
										/>
										<IconButton
											size="small"
											onClick={() => removeHeader(index)}
											aria-label={t(
												"pages.createMonitor.form.headers.option.removeAriaLabel"
											)}
										>
											<Icon icon={Trash2} />
										</IconButton>
									</Stack>
								))}
								<Button
									type="button"
									variant="outlined"
									color="secondary"
									disabled={headerFields.length >= MONITOR_HEADERS_MAX}
									onClick={() => appendHeader({ key: "", value: "" })}
									sx={{ alignSelf: "flex-start" }}
								>
									{t("pages.createMonitor.form.headers.option.addButton")}
								</Button>
							</Stack>
						}
					/>
				)}

				{showStep(2) && supportsGeoCheck(watchedType) && (
					<ConfigBox
						title={t("pages.createMonitor.form.geoChecks.title")}
						subtitle={t("pages.createMonitor.form.geoChecks.description")}
						rightContent={
							<Stack spacing={theme.spacing(LAYOUT.MD)}>
								<FormSwitchField
									name="geoCheckEnabled"
									label={t("pages.createMonitor.form.geoChecks.option.enabled.label")}
								/>
								{watchGeoCheckEnabled && (
									<Stack spacing={theme.spacing(LAYOUT.MD)}>
										<FormMultiSelectField
											name="geoCheckLocations"
											display="chips"
											options={locationOptions}
											fieldLabel={t(
												"pages.createMonitor.form.geoChecks.option.locations.label"
											)}
										/>
										<FormSelectField
											name="geoCheckInterval"
											fieldLabel={t(
												"pages.createMonitor.form.geoChecks.option.interval.label"
											)}
											options={geoCheckIntervalOptions}
										/>
									</Stack>
								)}
							</Stack>
						}
					/>
				)}
				<Stack
					direction="row"
					justifyContent={!isEditMode ? "space-between" : "flex-end"}
				>
					{!isEditMode && (
						<Button
							type="button"
							variant="outlined"
							color="secondary"
							disabled={currentStep === 0}
							onClick={handleBack}
						>
							{t("common.buttons.back")}
						</Button>
					)}
					{!isEditMode && currentStep < totalSteps - 1 ? (
						<Button
							key="wizard-next"
							type="submit"
							variant="contained"
							color="primary"
						>
							{t("common.buttons.next")}
						</Button>
					) : (
						<Button
							key="wizard-save"
							loading={isSubmitting}
							type="submit"
							variant="contained"
							color="primary"
						>
							{t("common.buttons.save")}
						</Button>
					)}
				</Stack>
				<Dialog
					open={isDeleteDialogOpen}
					title={t("common.dialogs.delete.title")}
					content={t("common.dialogs.delete.description")}
					onConfirm={handleDeleteConfirm}
					onCancel={handleDeleteCancel}
					loading={isDeleting}
				/>
			</BasePage>
		</FormProvider>
	);
};

export default CreateMonitorPage;
