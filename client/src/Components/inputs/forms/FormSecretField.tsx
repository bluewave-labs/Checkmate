import { useState } from "react";
import {
	useFormContext,
	type FieldPath,
	type FieldValues,
	type PathValue,
} from "react-hook-form";
import { useTranslation } from "react-i18next";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";

import { Button, FieldLabel } from "@/Components/inputs";
import { FormTextField } from "@/Components/inputs/forms/FormTextField";
import { LAYOUT } from "@/Utils/Theme/constants";

type SecretFieldMode = "stored" | "replacing" | "clearing";

const maskedMultilineSx = {
	"&:not(.Mui-focused) textarea": { WebkitTextSecurity: "disc" },
};

interface FormSecretFieldProps<T extends FieldValues> {
	name: FieldPath<T>;
	clearName?: FieldPath<T>;
	isSet: boolean;
	fieldLabel: string;
	placeholder?: string;
	multiline?: boolean;
	rows?: number;
}

export const FormSecretField = <T extends FieldValues>({
	name,
	clearName,
	isSet,
	fieldLabel,
	placeholder,
	multiline = false,
	rows,
}: FormSecretFieldProps<T>) => {
	const theme = useTheme();
	const { t } = useTranslation();
	const { setValue } = useFormContext<T>();
	const [mode, setMode] = useState<SecretFieldMode>("stored");

	const setSecret = (value: string) => {
		setValue(name, value as PathValue<T, FieldPath<T>>, { shouldDirty: true });
	};

	const setClear = (clear: boolean) => {
		if (!clearName) return;
		setValue(clearName, clear as PathValue<T, FieldPath<T>>, { shouldDirty: true });
	};

	const keepStored = () => {
		setSecret("");
		setClear(false);
		setMode("stored");
	};

	const startClearing = () => {
		setSecret("");
		setClear(true);
		setMode("clearing");
	};

	const inputSx = multiline
		? { ...maskedMultilineSx, fontFamily: theme.typography.fontFamilyMonospace }
		: undefined;

	const input = (
		<FormTextField<T>
			name={name}
			type={multiline ? "text" : "password"}
			fieldLabel={fieldLabel}
			placeholder={placeholder}
			multiline={multiline}
			rows={rows}
			autoComplete="off"
			slotProps={{ input: { sx: inputSx } }}
		/>
	);

	if (!isSet) return input;

	if (mode === "replacing") {
		return (
			<Stack spacing={theme.spacing(LAYOUT.XS)}>
				{input}
				<Stack direction="row">
					<Button
						variant="text"
						size="small"
						onClick={keepStored}
					>
						{t("common.secret.keep")}
					</Button>
				</Stack>
			</Stack>
		);
	}

	if (mode === "clearing") {
		return (
			<Stack spacing={theme.spacing(LAYOUT.XXS)}>
				<FieldLabel>{fieldLabel}</FieldLabel>
				<Typography color={theme.palette.text.secondary}>
					{t("common.secret.willBeRemoved")}
				</Typography>
				<Stack direction="row">
					<Button
						variant="text"
						size="small"
						onClick={keepStored}
					>
						{t("common.secret.undo")}
					</Button>
				</Stack>
			</Stack>
		);
	}

	return (
		<Stack spacing={theme.spacing(LAYOUT.XXS)}>
			<FieldLabel>{fieldLabel}</FieldLabel>
			<Typography color={theme.palette.text.secondary}>
				{t("common.secret.stored")}
			</Typography>
			<Stack
				direction="row"
				spacing={theme.spacing(LAYOUT.XS)}
			>
				<Button
					variant="contained"
					color="secondary"
					size="small"
					onClick={() => setMode("replacing")}
				>
					{t("common.secret.replace")}
				</Button>
				{clearName && (
					<Button
						variant="contained"
						color="error"
						size="small"
						onClick={startClearing}
					>
						{t("common.secret.remove")}
					</Button>
				)}
			</Stack>
		</Stack>
	);
};
