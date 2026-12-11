const DOCS_URL = "https://checkmate.so/docs";

export const NAV_CARD_DOCS = {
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

export const NAV_CARD_EXAMPLES = ["first", "second"] as const;
export type NavCardExample = (typeof NAV_CARD_EXAMPLES)[number];

export const NAV_CARD_MAX_WIDTH = 280;
export const NAV_CARD_OPEN_DELAY_MS = 500;
export const NAV_CARD_COLLAPSED_OPEN_DELAY_MS = 100;
