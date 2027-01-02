import { BasePage, ConfigBox } from "@/Components/design-elements";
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
import type { GroupFormData } from "@/Validation/group";
import type { Group } from "@/Types/Group";
import { useTranslation } from "react-i18next";
import { useGroupsForm } from "@/Hooks/useGroupsForm";
import { FormTextField } from "@/Components/inputs/forms/FormTextField";
import { LAYOUT } from "@/Utils/Theme/constants";

const GroupsCreatePage = () => {
	const { t } = useTranslation();
	const theme = useTheme();
	const navigate = useNavigate();
	const { groupId } = useParams<{ groupId: string }>();
	const isEditMode = Boolean(groupId);

	const { data: existingGroup } = useGet<Group>(isEditMode ? `/groups/${groupId}` : null);

	const { post, loading: isSubmitting } = usePost<GroupFormData, Group>();
	const { patch, loading: isPatching } = usePatch<GroupFormData, Group>();

	const { schema, defaults } = useGroupsForm({ data: existingGroup });

	const form = useForm<GroupFormData>({
		resolver: zodResolver(schema),
		defaultValues: defaults,
	});

	const { reset, handleSubmit } = form;

	useEffect(() => {
		reset(defaults);
	}, [defaults, reset]);

	const saveGroup = (data: GroupFormData) => {
		if (isEditMode) return patch(`/groups/${groupId}`, data);
		return post("/groups", data);
	};

	const onSubmit = async (data: GroupFormData) => {
		const result = await saveGroup(data);
		if (!result?.success) return;
		await mutate((key) => typeof key === "string" && key.startsWith("/groups"));
		navigate("/settings?tab=groups");
	};

	return (
		<FormProvider {...form}>
			<BasePage
				component="form"
				onSubmit={handleSubmit(onSubmit)}
			>
				<ConfigBox
					title={t("pages.groups.form.name.title")}
					subtitle={t("pages.groups.form.name.description")}
					rightContent={
						<FormTextField
							name="name"
							fieldLabel={t("pages.groups.form.name.optionName")}
							placeholder={t("pages.groups.form.name.placeholder")}
						/>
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

export default GroupsCreatePage;
