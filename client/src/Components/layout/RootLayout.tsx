import { Sidebar } from "@/Components/sidebar";
import { Outlet, useLocation } from "react-router";
import { ErrorBoundary } from "@/Components/layout/ErrorBoundary";
import Stack from "@mui/material/Stack";
import { useMediaQuery } from "@mui/material";
import { useSidebar } from "@/Hooks/useSidebar";

import { useTheme } from "@mui/material";
import { LAYOUT } from "@/Utils/Theme/constants";

const RootLayout = () => {
	const theme = useTheme();
	const isSmall = useMediaQuery(theme.breakpoints.down("md"));
	const { collapsedWidth } = useSidebar();
	const location = useLocation();

	return (
		<Stack flexDirection="row">
			<Sidebar />
			<Stack
				flex={1}
				padding={theme.spacing(LAYOUT.SM)}
				overflow={"hidden"}
				bgcolor={
					theme.palette.mode === "dark"
						? "rgba(255, 255, 255, 0.01)"
						: "rgba(124, 116, 116, 0.01)"
				}
				alignItems="center"
				paddingLeft={isSmall ? `${collapsedWidth + 12}px` : theme.spacing(LAYOUT.XL)}
			>
				<Stack
					maxWidth={1280}
					width="100%"
					paddingY={theme.spacing(LAYOUT.SM)}
					flex={1}
				>
					<ErrorBoundary resetKey={location.pathname}>
						<Outlet />
					</ErrorBoundary>
				</Stack>
			</Stack>
		</Stack>
	);
};

export default RootLayout;
