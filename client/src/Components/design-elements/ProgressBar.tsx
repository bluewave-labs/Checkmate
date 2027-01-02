import { LAYOUT } from "@/Utils/Theme/constants";
import Box from "@mui/material/Box";
import { useTheme } from "@mui/material/styles";

export interface ProgressBarSegment {
	key: string;
	ratio: number;
	color: string;
}

interface ProgressBarProps {
	fillRatio?: number;
	fillColor?: string;
	segments?: ProgressBarSegment[];
}

const clampRatio = (ratio: number) => Math.min(1, Math.max(0, ratio));

export const ProgressBar = ({ fillRatio = 0, fillColor, segments }: ProgressBarProps) => {
	const theme = useTheme();
	const fills = segments ?? [
		{ key: "fill", ratio: fillRatio, color: fillColor ?? theme.palette.primary.main },
	];
	const fillRadius = segments ? 0 : theme.shape.borderRadius;

	return (
		<Box
			display={"flex"}
			height={theme.spacing(LAYOUT.XS)}
			borderRadius={theme.shape.borderRadius}
			bgcolor={theme.palette.neutral.hairline}
			overflow="hidden"
		>
			{fills.map((fill) => (
				<Box
					key={fill.key}
					height="100%"
					width={`${clampRatio(fill.ratio) * 100}%`}
					borderRadius={fillRadius}
					bgcolor={fill.color}
				/>
			))}
		</Box>
	);
};
