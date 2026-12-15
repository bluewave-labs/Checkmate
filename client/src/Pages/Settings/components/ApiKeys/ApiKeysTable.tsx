import { ActionsMenu, type ActionMenuItem } from "@/Components/actions-menu";
import Typography from "@mui/material/Typography";
import type { Header } from "@/Components/design-elements/Table";
import { Table } from "@/Components/design-elements";
import { Pagination } from "@/Components/design-elements/Table";
import { useClientPagination } from "@/Hooks/useClientPagination";
import { useFormatDate } from "@/Hooks/useFormatDate";

import { toApiKeyAccessLevel, type ApiKey } from "@/Types/ApiKey";
import { useTranslation } from "react-i18next";
import { useTheme } from "@mui/material";

interface ApiKeysTableProps {
	apiKeys: ApiKey[];
	setSelectedApiKey: (apiKey: ApiKey) => void;
}

export const ApiKeysTable = ({ apiKeys, setSelectedApiKey }: ApiKeysTableProps) => {
	const { t } = useTranslation();
	const theme = useTheme();
	const formatDate = useFormatDate();
	const { pagedRows, paginationProps } = useClientPagination(apiKeys);

	const getScopeLabel = (scopes: string[]): string => {
		const level = toApiKeyAccessLevel(scopes);
		if (!level) return scopes.join(", ");
		return t(`pages.apiKeys.access.${level}.label`);
	};

	const getAccessLabel = (apiKey: ApiKey): string => {
		const role = t(`common.auth.roles.${apiKey.role}`);
		return `${role}: ${getScopeLabel(apiKey.scopes)}`;
	};

	const getDateLabel = (value?: string): string => {
		if (!value) return t("pages.apiKeys.table.never");
		return formatDate(value, "dateTime");
	};

	const getActions = (apiKey: ApiKey): ActionMenuItem[] => {
		return [
			{
				id: 1,
				label: (
					<Typography color={theme.palette.error.main}>
						{t("pages.common.monitors.actions.delete")}
					</Typography>
				),
				action: async () => {
					setSelectedApiKey(apiKey);
				},
				closeMenu: true,
			},
		];
	};

	const headers: Header<ApiKey>[] = [
		{
			id: "name",
			content: t("common.table.headers.name"),
			render: (row) => {
				return <Typography>{row.name}</Typography>;
			},
		},
		{
			id: "access",
			content: t("pages.apiKeys.table.headers.access"),
			render: (row) => {
				return <Typography>{getAccessLabel(row)}</Typography>;
			},
		},
		{
			id: "createdAt",
			content: t("pages.apiKeys.table.headers.created"),
			render: (row) => {
				return <Typography>{formatDate(row.createdAt, "dateTime")}</Typography>;
			},
		},
		{
			id: "lastUsedAt",
			content: t("pages.apiKeys.table.headers.lastUsed"),
			render: (row) => {
				return <Typography>{getDateLabel(row.lastUsedAt)}</Typography>;
			},
		},
		{
			id: "expiresAt",
			content: t("pages.apiKeys.table.headers.expires"),
			render: (row) => {
				return <Typography>{getDateLabel(row.expiresAt)}</Typography>;
			},
		},
		{
			id: "actions",
			content: t("common.table.headers.actions"),
			render: (row) => {
				return <ActionsMenu items={getActions(row)} />;
			},
		},
	];

	return (
		<>
			<Table
				headers={headers}
				data={pagedRows}
			/>
			{apiKeys.length > 0 && <Pagination {...paginationProps} />}
		</>
	);
};
