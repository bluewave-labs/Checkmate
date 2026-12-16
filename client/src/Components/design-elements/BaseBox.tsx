import Box, { type BoxProps } from "@mui/material/Box";
import { useTheme } from "@mui/material/styles";
import { forwardRef } from "react";

type BaseBoxProps = BoxProps & { interactive?: boolean };

export const BaseBox = forwardRef<HTMLDivElement, BaseBoxProps>(
	({ sx, interactive, ...rest }, ref) => {
		const theme = useTheme();
		return (
			<Box
				ref={ref}
				{...rest}
				bgcolor={theme.palette.background.paper}
				border={`1px solid ${theme.palette.divider}`}
				borderRadius={theme.shape.borderRadius}
				sx={{
					...(interactive && {
						cursor: "pointer",
						"&:hover": {
							backgroundColor: theme.palette.action.rowHover,
							borderColor: theme.palette.neutral.border,
						},
					}),
					...sx,
				}}
			/>
		);
	}
);

BaseBox.displayName = "BaseBox";
