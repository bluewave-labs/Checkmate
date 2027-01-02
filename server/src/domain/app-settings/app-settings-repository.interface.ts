import type { Settings, SettingsUpdate } from "@/domain/app-settings/app-settings.type.js";
export interface ISettingsRepository {
	// create
	create(settings: Partial<Settings>): Promise<Settings>;
	// fetch
	findSingleton(): Promise<Settings | null>;
	findOrCreateTelemetryInstanceId(): Promise<string | null>;
	findPagespeedApiKey(): Promise<string | null>;
	findSystemEmailPassword(): Promise<string | null>;
	// update
	update(settings: SettingsUpdate): Promise<Settings>;
	// delete
	deleteLegacy: () => Promise<boolean>;
}
