export const ApiKeyScopeActions = ["read", "write"] as const;
export type ApiKeyScopeAction = (typeof ApiKeyScopeActions)[number];

export const ALL_RESOURCES = "*";
export type ApiKeyScope = `${string}:${ApiKeyScopeAction}`;

export const toScope = (resource: string, action: ApiKeyScopeAction): ApiKeyScope => `${resource}:${action}`;

export const scopeAllows = (granted: readonly string[], required: ApiKeyScope): boolean => {
	const action = required.slice(required.lastIndexOf(":") + 1);
	return granted.includes(required) || granted.includes(`${ALL_RESOURCES}:${action}`);
};

// A scope is formatted as resource:action, eg monitors:read, incidents:write etc
// An API key entry in the DB will have an array of scopes, eg ["monitors:read", "incidents:read", "maintenance-window:write"]
// Wildcard grants all resources, eg *.read or *.write
