import Stack from "@mui/material/Stack";
import CircularProgress from "@mui/material/CircularProgress";
import { useTheme } from "@mui/material/styles";
import { BaseFallback, EmptyFallback, ErrorFallback } from "@/Components/design-elements";
import { GroupsTable } from "./GroupsTable";
import { Dialog } from "@/Components/inputs";
import { HeaderCreate } from "@/Components/common";
import { LAYOUT } from "@/Utils/Theme/constants";

import { useState } from "react";
import { useGet, useDelete } from "@/Hooks/UseApi";
import { useTranslation } from "react-i18next";
import type { Group } from "@/Types/Group";
import { useIsAdmin } from "@/Hooks/useIsAdmin";

export const GroupsSettings = () => {
	const { t } = useTranslation();
	const theme = useTheme();
	const isAdmin = useIsAdmin();

	const [selectedGroup, setSelectedGroup] = useState<Group | null>(null);
	const isDialogOpen = Boolean(selectedGroup);

	const {
		data: groups,
		isLoading,
		isValidating,
		error,
		refetch,
	} = useGet<Group[]>("/groups/team", {}, { keepPreviousData: true });

	const { deleteFn, loading: isDeleting } = useDelete();

	const handleConfirm = async () => {
		if (!selectedGroup) return;
		await deleteFn(`/groups/${selectedGroup.id}`);
		setSelectedGroup(null);
		refetch();
	};

	const handleCancel = () => {
		setSelectedGroup(null);
	};

	const isFetching = isLoading || isValidating;
	const hasItems = (groups?.length ?? 0) > 0;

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
			<EmptyFallback
				title={t("pages.groups.fallback.title")}
				description={t("pages.groups.fallback.description")}
				showActionButton={isAdmin}
				actionButtonText={t("pages.groups.fallback.actionButton")}
				actionLink="/groups/create"
			/>
		);
	}

	return (
		<Stack spacing={theme.spacing(LAYOUT.LG)}>
			<HeaderCreate
				path="/groups/create"
				isLoading={isFetching}
				isAdmin={isAdmin}
			/>
			<GroupsTable
				groups={groups ?? []}
				setSelectedGroup={setSelectedGroup}
			/>
			<Dialog
				open={isDialogOpen}
				title={t("pages.groups.delete.title", { name: selectedGroup?.name })}
				content={t("pages.groups.delete.description")}
				onConfirm={handleConfirm}
				onCancel={handleCancel}
				loading={isDeleting}
			/>
		</Stack>
	);
};
