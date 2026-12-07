import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import Box from "@mui/material/Box";
import { Link as RouterLink } from "react-router-dom";
import { useTheme } from "@mui/material/styles";
import { ChevronLeft } from "lucide-react";
import { SPACING } from "@/Utils/Theme/constants";
import { typographyLevels, fontWeights } from "@/Utils/Theme/Palette";

import type { ReactNode } from "react";
import Icon from "./Icon";

interface PageHeaderProps {
	title: string;
	description?: ReactNode;
	backTo?: string;
	backLabel?: string;
}

export const PageHeader = ({
	title,
	description,
	backTo,
	backLabel,
}: PageHeaderProps) => {
	const theme = useTheme();

	return (
		<Stack gap={theme.spacing(SPACING.SM)}>
			{backTo && backLabel && (
				<Box
					component={RouterLink}
					to={backTo}
					display="inline-flex"
					gap={SPACING.XS}
					color={theme.palette.text.secondary}
					fontSize={typographyLevels.base}
					mb={theme.spacing(SPACING.SM)}
					alignItems={"center"}
					sx={{
						textDecoration: "none",
						"&:hover": { color: theme.palette.text.primary },
					}}
				>
					<Icon
						icon={ChevronLeft}
						size={14}
					/>
					{backLabel}
				</Box>
			)}
			<Typography
				component="h1"
				fontSize={typographyLevels.xxl}
				fontWeight={fontWeights.medium}
				color={theme.palette.text.primary}
				lineHeight={1.3}
				letterSpacing="-0.02em"
			>
				{title}
			</Typography>
			{description && (
				<Typography
					fontSize={typographyLevels.base}
					color={theme.palette.text.secondary}
					lineHeight={1.5}
					maxWidth="108ch"
				>
					{description}
				</Typography>
			)}
		</Stack>
	);
};
