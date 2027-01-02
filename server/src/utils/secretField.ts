export const SecretActions = ["keep", "replace", "clear"] as const;
export type SecretAction = (typeof SecretActions)[number];

export const toSecretAction = (value: string | undefined, clear: boolean | undefined): SecretAction => {
	if (clear === true) return "clear";
	if (value?.trim()) return "replace";
	return "keep";
};
