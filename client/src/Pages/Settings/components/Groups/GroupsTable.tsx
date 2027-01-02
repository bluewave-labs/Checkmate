import { ActionsMenu, type ActionMenuItem } from "@/Components/actions-menu";
import Typography from "@mui/material/Typography";
import type { Header } from "@/Components/design-elements/Table";
import { Table } from "@/Components/design-elements";
import { Pagination } from "@/Components/design-elements/Table";
import { useClientPagination } from "@/Hooks/useClientPagination";
import { useIsAdmin } from "@/Hooks/useIsAdmin";

import type { Group } from "@/Types/Group";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { useTheme } from "@mui/material";

interface GroupsTableProps {
	groups: Group[];
	setSelectedGroup: (group: Group) => void;
}

export const GroupsTable = ({ groups, setSelectedGroup }: GroupsTableProps) => {
	const navigate = useNavigate();
	const { t } = useTranslation();
	const theme = useTheme();
	const isAdmin = useIsAdmin();
	const { pagedRows, paginationProps } = useClientPagination(groups);

	const getActions = (group: Group): ActionMenuItem[] => {
		return [
			{
				id: 1,
				label: t("pages.groups.actions.rename"),
				action: () => {
					navigate(`/groups/configure/${group.id}`);
				},
				closeMenu: true,
			},
			{
				id: 2,
				label: (
					<Typography color={theme.palette.error.main}>
						{t("pages.common.monitors.actions.delete")}
					</Typography>
				),
				action: () => {
					setSelectedGroup(group);
				},
				closeMenu: true,
			},
		];
	};

	const getHeaders = () => {
		const headers: Header<Group>[] = [
			{
				id: "name",
				content: t("common.table.headers.name"),
				render: (row) => {
					return <Typography>{row.name}</Typography>;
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
		return isAdmin ? headers : headers.filter((header) => header.id !== "actions");
	};

	return (
		<>
			<Table
				headers={getHeaders()}
				data={pagedRows}
				onRowClick={
					isAdmin
						? (row) => {
								navigate(`/groups/configure/${row.id}`);
							}
						: undefined
				}
			/>
			{groups.length > 0 && <Pagination {...paginationProps} />}
		</>
	);
};
