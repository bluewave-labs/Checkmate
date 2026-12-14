import { ConfigBox, CopyRow } from "@/Components/design-elements";
import Stack from "@mui/material/Stack";
import { useTheme } from "@mui/material/styles";
import { useTranslation } from "react-i18next";
import { BASE_URL } from "@/Utils/ApiClient";
import { LAYOUT } from "@/Utils/Theme/constants";

const MCP_SERVER_NAME = "checkmate";
const API_KEY_PLACEHOLDER = "<your-api-key>";

const getMcpUrl = () =>
	new URL(`${BASE_URL.replace(/\/$/, "")}/mcp`, window.location.origin).toString();

const getDescriptionKey = (apiKey?: string) => {
	if (apiKey) return "pages.apiKeys.mcp.descriptionWithKey";
	return "pages.apiKeys.mcp.descriptionWithoutKey";
};

interface McpSetupProps {
	apiKey?: string;
}

export const McpSetup = ({ apiKey }: McpSetupProps) => {
	const { t } = useTranslation();
	const theme = useTheme();

	const url = getMcpUrl();
	const key = apiKey ?? API_KEY_PLACEHOLDER;
	const claudeCodeCommand = `claude mcp add --transport http ${MCP_SERVER_NAME} ${url} --header "Authorization: Bearer ${key}"`;
	const codexConfig = [
		`[mcp_servers.${MCP_SERVER_NAME}]`,
		`url = "${url}"`,
		`http_headers = { "Authorization" = "Bearer ${key}" }`,
	].join("\n");

	return (
		<ConfigBox
			title={t("pages.apiKeys.mcp.title")}
			subtitle={t(getDescriptionKey(apiKey))}
			rightContent={
				<Stack spacing={theme.spacing(LAYOUT.MD)}>
					<CopyRow
						label={t("pages.apiKeys.mcp.urlLabel")}
						value={url}
					/>
					<CopyRow
						label={t("pages.apiKeys.mcp.claudeCodeLabel")}
						value={claudeCodeCommand}
					/>
					<CopyRow
						label={t("pages.apiKeys.mcp.codexLabel")}
						value={codexConfig}
					/>
				</Stack>
			}
		/>
	);
};
