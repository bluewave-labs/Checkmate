import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { Check } from "lucide-react";
import { useTheme } from "@mui/material/styles";
import { LAYOUT } from "@/Utils/Theme/constants";
import Icon from "./Icon";
import { fontWeights } from "@/Utils/Theme/Palette";

export const BulletPointCheck = ({
	text,
	noHighlightText,
	variant = "info",
}: {
	text: string;
	noHighlightText?: string;
	variant?: "success" | "error" | "info";
}) => {
	const theme = useTheme();
	const colors: Record<string, string | undefined> = {
		success: theme.palette.success.main,
		error: theme.palette.error.main,
		info: theme.palette.text.secondary,
	};

	return (
		<Stack
			direction="row"
			gap={theme.spacing(LAYOUT.SM)}
			alignItems="center"
		>
			<Icon
				icon={Check}
				color={variant === "info" ? theme.palette.text.secondary : colors[variant]}
				style={{
					flexShrink: 0,
				}}
			/>
			<Typography
				component="span"
				color={variant === "info" ? theme.palette.text.secondary : colors[variant]}
				fontWeight={fontWeights.medium}
				sx={{
					opacity: 0.9,
				}}
			>
				{noHighlightText && (
					<Typography
						component="span"
						fontWeight={fontWeights.regular}
					>
						{noHighlightText}{" "}
					</Typography>
				)}
				{text}
			</Typography>
		</Stack>
	);
};
