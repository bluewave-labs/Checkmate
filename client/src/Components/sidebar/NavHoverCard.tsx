import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import Divider from "@mui/material/Divider";
import Link from "@mui/material/Link";
import { useTheme } from "@mui/material/styles";
import { useTranslation } from "react-i18next";
import { ArrowUpRight } from "lucide-react";
import { Icon } from "@/Components/design-elements";
import { LAYOUT } from "@/Utils/Theme/constants";
import { fontWeights, typographyLevels } from "@/Utils/Theme/Palette";

const DOCS_URL = "https://checkmate.so/docs";

const NAV_CARD_DOCS = {
	dashboard: `${DOCS_URL}/getting-started/dashboard`,
	uptime: `${DOCS_URL}/uptime-monitoring`,
	docker: `${DOCS_URL}/docker`,
	infrastructure: `${DOCS_URL}/infrastructure`,
	pagespeed: `${DOCS_URL}/pagespeed`,
	incidents: `${DOCS_URL}/incidents`,
	notifications: `${DOCS_URL}/notifications`,
	maintenance: `${DOCS_URL}/maintenance`,
	status: `${DOCS_URL}/status-pages`,
	checks: `${DOCS_URL}/checks`,
	logs: `${DOCS_URL}/logs`,
	settings: `${DOCS_URL}/settings`,
} as const;

export type NavCardPath = keyof typeof NAV_CARD_DOCS;

const NAV_CARD_EXAMPLES = ["first", "second"] as const;

export const NavHoverCard = ({ path, name }: { path: NavCardPath; name: string }) => {
	const theme = useTheme();
	const { t } = useTranslation();

	return (
		<Stack
			gap={theme.spacing(LAYOUT.XS)}
			py={theme.spacing(LAYOUT.XS)}
		>
			<Typography
				fontSize={typographyLevels.m}
				fontWeight={fontWeights.semibold}
				color={theme.palette.common.white}
			>
				{name}
			</Typography>
			<Typography
				fontSize={typographyLevels.sm}
				color={theme.palette.common.white}
			>
				{t(`components.sidebar.cards.${path}.description`)}
			</Typography>
			<Divider sx={{ borderColor: theme.palette.neutral.tooltipDivider }} />
			<Typography
				fontSize={typographyLevels.s}
				fontWeight={fontWeights.medium}
				color={theme.palette.neutral.tooltipMuted}
			>
				{t("components.sidebar.cards.forExample")}
			</Typography>
			{NAV_CARD_EXAMPLES.map((example) => (
				<Typography
					key={example}
					fontSize={typographyLevels.sm}
					color={theme.palette.neutral.tooltipMuted}
				>
					{t(`components.sidebar.cards.${path}.examples.${example}`)}
				</Typography>
			))}
			<Link
				href={NAV_CARD_DOCS[path]}
				target="_blank"
				rel="noopener noreferrer"
				display="inline-flex"
				alignItems="center"
				gap={theme.spacing(LAYOUT.XXS)}
				mt={theme.spacing(LAYOUT.XS)}
				fontSize={typographyLevels.sm}
				fontWeight={fontWeights.medium}
				color={theme.palette.common.white}
				underline="always"
			>
				{t("components.sidebar.cards.readDocs")}
				<Icon
					icon={ArrowUpRight}
					size={14}
				/>
			</Link>
		</Stack>
	);
};
