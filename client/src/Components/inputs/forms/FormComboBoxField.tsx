import {
	Controller,
	useFormContext,
	type FieldPath,
	type FieldValues,
} from "react-hook-form";
import { Autocomplete } from "@/Components/inputs";

interface FormComboBoxProps<T extends FieldValues> {
	name: FieldPath<T>;
	options: string[];
	fieldLabel?: string;
	placeholder?: string;
}

type ComboBoxOption = { id: string; name: string };

const getOptionLabel = (option: ComboBoxOption | string): string => {
	if (typeof option === "string") return option;
	return option.name;
};

export const FormComboBoxField = <T extends FieldValues>({
	name,
	options,
	fieldLabel,
	placeholder,
}: FormComboBoxProps<T>) => {
	const { control } = useFormContext<T>();
	const comboBoxOptions: ComboBoxOption[] = options.map((option) => ({
		id: option,
		name: option,
	}));
	return (
		<Controller
			name={name}
			control={control}
			render={({ field, fieldState }) => (
				<Autocomplete
					freeSolo
					forcePopupIcon
					openOnFocus
					options={comboBoxOptions}
					getOptionLabel={getOptionLabel}
					inputValue={field.value ?? ""}
					onInputChange={(_: unknown, value: string) => field.onChange(value)}
					onBlur={field.onBlur}
					fieldLabel={fieldLabel}
					placeholder={placeholder}
					error={!!fieldState.error}
					helperText={fieldState.error?.message ?? ""}
				/>
			)}
		/>
	);
};
