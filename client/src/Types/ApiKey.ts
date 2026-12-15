export const ApiKeyRoles = ["user", "admin"] as const;
export type ApiKeyRole = (typeof ApiKeyRoles)[number];

export interface ApiKey {
	id: string;
	teamId: string;
	createdBy: string;
	name: string;
	keyId: string;
	role: ApiKeyRole;
	scopes: string[];
	expiresAt?: string;
	lastUsedAt?: string;
	createdAt: string;
	updatedAt: string;
}

export interface CreatedApiKey {
	apiKey: ApiKey;
	key: string;
}

export const ApiKeyAccessLevels = ["read", "readWrite"] as const;
export type ApiKeyAccessLevel = (typeof ApiKeyAccessLevels)[number];

export const API_KEY_ACCESS_SCOPES: Record<ApiKeyAccessLevel, string[]> = {
	read: ["*:read"],
	readWrite: ["*:read", "*:write"],
};

export const toApiKeyAccessLevel = (scopes: string[]): ApiKeyAccessLevel | null => {
	const match = ApiKeyAccessLevels.find((level) => {
		const expected = API_KEY_ACCESS_SCOPES[level];
		return (
			expected.length === scopes.length &&
			expected.every((scope) => scopes.includes(scope))
		);
	});
	return match ?? null;
};
