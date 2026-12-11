export interface SettingsThresholds {
	cpu?: number;
	memory?: number;
	disk?: number;
	temperature?: number;
}

export interface Settings {
	id: string;
	checkTTL: number;
	rollupTTL: number;
	language: string;
	systemEmailHost?: string;
	systemEmailPort?: number;
	systemEmailAddress?: string;
	systemEmailDisplayName?: string;
	systemEmailUser?: string;
	systemEmailConnectionHost?: string;
	systemEmailTLSServername?: string;
	systemEmailSecure: boolean;
	systemEmailPool: boolean;
	systemEmailIgnoreTLS: boolean;
	systemEmailRequireTLS: boolean;
	systemEmailRejectUnauthorized: boolean;
	showURL: boolean;
	pagespeedKeySet: boolean;
	emailPasswordSet: boolean;
	singleton: boolean;
	globalThresholds?: SettingsThresholds;
	globalProxyEnabled: boolean;
	globalProxyId?: string | null;
	egressCheckEnabled: boolean;
	egressCheckTargets: string[];
	createdAt: string;
	updatedAt: string;
}

export interface AppSettingsResponse {
	mcpEnabled: boolean;
	globalProxy: {
		id: string;
		name: string;
		host: string;
		port: number;
	} | null;
	settings: Settings;
}

export interface AppVersionInfo {
	latest: string | null;
	updateAvailable: boolean;
}
