import Typography from "@mui/material/Typography";
import { ActionsMenu, type ActionMenuItem } from "@/Components/actions-menu";

import { useTranslation } from "react-i18next";
import { useTheme } from "@mui/material/styles";
import { useNavigate } from "react-router-dom";
import { usePost, usePatch } from "@/Hooks/UseApi";
import type { Monitor } from "@/Types/Monitor";
import type { Group } from "@/Types/Group";
const isBrowserOpenable = (monitor: Monitor): boolean => {
	if (monitor.type !== "http" && monitor.type !== "pagespeed") return false;
	return /^https?:\/\//i.test(monitor.url ?? "");
};

interface MonitorActionsMenuProps {
	monitor: Monitor;
	groups: Group[];
	configurePath: string;
	refetch: () => void;
	onDelete: (monitor: Monitor) => void;
}

export const MonitorActionsMenu = ({
	monitor,
	groups,
	configurePath,
	refetch,
	onDelete,
}: MonitorActionsMenuProps) => {
	const { t } = useTranslation();
	const theme = useTheme();
	const navigate = useNavigate();
	const { post } = usePost<Record<string, never>, Monitor>();
	const { patch } = usePatch<{ groupId: string | null }, Monitor>();

	const setGroup = async (groupId: string | null) => {
		await patch(`/monitors/${monitor.id}`, { groupId });
		refetch();
	};

	const actions: ActionMenuItem[] = [];
	if (isBrowserOpenable(monitor)) {
		actions.push({
			id: "open-site",
			label: t("pages.common.monitors.actions.openSite"),
			action: () => {
				window.open(monitor.url, "_blank", "noreferrer");
			},
			closeMenu: true,
		});
	}

	actions.push(
		{
			id: "details",
			label: t("pages.common.monitors.actions.details"),
			action: () => {
				navigate(`${monitor.id}`);
			},
		},
		{
			id: "incidents",
			label: t("pages.common.monitors.actions.incidents"),
			action: () => {
				navigate(`/incidents?monitorId=${monitor.id}`);
			},
		},
		{
			id: "configure",
			label: t("pages.common.monitors.actions.configure"),
			adminOnly: true,
			action: () => {
				navigate(configurePath);
			},
		},
		{
			id: "pause",
			label:
				monitor.isActive === false
					? t("pages.common.monitors.actions.resume")
					: t("pages.common.monitors.actions.pause"),
			adminOnly: true,
			action: async () => {
				await post(`/monitors/pause/${monitor.id}`, {});
				refetch();
			},
			closeMenu: true,
		}
	);
	const otherGroups = groups.filter((group) => group.id !== monitor.groupId);
	if (otherGroups.length > 0) {
		actions.push({
			id: "add-to-group",
			label: monitor.groupId
				? t("pages.common.monitors.actions.moveToGroup")
				: t("pages.common.monitors.actions.addToGroup"),
			adminOnly: true,
			items: otherGroups.map((group) => ({
				id: group.id,
				label: group.name,
				action: () => setGroup(group.id),
				closeMenu: true,
			})),
		});
	}
	if (monitor.groupId) {
		actions.push({
			id: "remove-from-group",
			label: t("pages.common.monitors.actions.removeFromGroup"),
			adminOnly: true,
			action: () => setGroup(null),
			closeMenu: true,
		});
	}
	actions.push({
		id: "delete",
		label: (
			<Typography color={theme.palette.error.main}>
				{t("pages.common.monitors.actions.delete")}
			</Typography>
		),
		adminOnly: true,
		action: () => onDelete(monitor),
		closeMenu: true,
	});
	return <ActionsMenu items={actions} />;
};
