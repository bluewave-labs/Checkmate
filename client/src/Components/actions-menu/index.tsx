import React, { useState } from "react";
import { Settings, ChevronRight } from "lucide-react";
import { useTheme } from "@mui/material/styles";
import { useIsAdmin } from "@/Hooks/useIsAdmin";
import { IconButton, Menu, MenuItem } from "@/Components/inputs";
import { Icon } from "@/Components/design-elements";
import { LAYOUT } from "@/Utils/Theme/constants";

export type ActionMenuItem = {
	id: number | string;
	label: React.ReactNode;
	action?: Function;
	items?: ActionMenuItem[];
	closeMenu?: boolean;
	adminOnly?: boolean;
};

type Submenu = {
	anchorEl: HTMLElement;
	parentId: ActionMenuItem["id"];
	items: ActionMenuItem[];
};

export const ActionsMenu = ({ items }: { items: ActionMenuItem[] }) => {
	const isAdmin = useIsAdmin();
	const theme = useTheme();
	const [submenu, setSubmenu] = useState<Submenu | null>(null);
	const [anchorEl, setAnchorEl] = useState<null | any>(null);
	const open = Boolean(anchorEl);

	const visibleItems = items.filter((item) => !item.adminOnly || isAdmin);

	const handleClick = (e: React.MouseEvent<any>) => {
		e.stopPropagation();
		setAnchorEl(e.currentTarget);
	};

	const handleClose = (e: React.MouseEvent<any>) => {
		e.stopPropagation();
		setSubmenu(null);
		setAnchorEl(null);
	};

	const handleCloseSubmenu = (e: React.SyntheticEvent) => {
		e.stopPropagation();
		setSubmenu(null);
	};

	const handleItemClick = (e: React.MouseEvent<HTMLLIElement>, item: ActionMenuItem) => {
		e.stopPropagation();
		if (item.items) {
			setSubmenu({ anchorEl: e.currentTarget, parentId: item.id, items: item.items });
			return;
		}
		if (item.closeMenu) handleClose(e);
		item.action?.();
	};

	return (
		<div>
			<IconButton
				onClick={handleClick}
				sx={{
					"&:hover": {
						backgroundColor: theme.palette.action.controlHover,
					},
				}}
			>
				<Icon
					icon={Settings}
					size={20}
				/>
			</IconButton>
			<Menu
				anchorEl={anchorEl}
				open={open}
				onClose={handleClose}
			>
				{visibleItems.map((item) => (
					<MenuItem
						key={item.id}
						aria-haspopup={item.items ? "menu" : undefined}
						aria-expanded={item.items ? submenu?.parentId === item.id : undefined}
						onClick={(e: React.MouseEvent<HTMLLIElement>) => handleItemClick(e, item)}
						sx={{ gap: theme.spacing(LAYOUT.XS), justifyContent: "space-between" }}
					>
						{item.label}
						{item.items && (
							<Icon
								icon={ChevronRight}
								size={16}
							/>
						)}
					</MenuItem>
				))}
			</Menu>
			<Menu
				anchorEl={submenu?.anchorEl}
				open={Boolean(submenu)}
				onClose={handleCloseSubmenu}
				anchorOrigin={{ vertical: "top", horizontal: "right" }}
				transformOrigin={{ vertical: "top", horizontal: "left" }}
			>
				{(submenu?.items ?? []).map((item) => (
					<MenuItem
						key={item.id}
						onClick={(e: React.MouseEvent<HTMLLIElement>) => handleItemClick(e, item)}
					>
						{item.label}
					</MenuItem>
				))}
			</Menu>
		</div>
	);
};
