import { z } from "zod";
import { type UserRole } from "@/domain/users/user.type.js";

export const passwordPattern =
	/^(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[!?@#$%^&*()\-_=+[\]{};:'",.~`|\\/])[A-Za-z0-9!?@#$%^&*()\-_=+[\]{};:'",.~`|\\/]+$/;

export const passwordValidation = z
	.string()
	.min(8, "Password must be at least 8 characters")
	.regex(passwordPattern, "Password must contain at least one lowercase letter, one uppercase letter, one number, and one special character");

export const nameValidation = z
	.string()
	.trim()
	.max(50, "Name must be less than 50 characters")
	.regex(
		/^(?=.*[\p{L}\p{Sc}])[\p{L}\p{Sc}\s'\-().]+$/u,
		"Names must contain at least 1 letter and may only include letters, currency symbols, spaces, apostrophes, hyphens (-), periods (.), and parentheses ()."
	);

export const lowercaseEmailValidation = z.email().transform((val) => val.toLowerCase());

export const dnsServerValidation = z
	.string()
	.min(1, "DNS server is required")
	.refine((v) => z.ipv4().safeParse(v).success || z.ipv6().safeParse(v).success, "Enter a valid IPv4 or IPv6 address (e.g. 8.8.8.8)");

// Canonical casing matters: MongoDB's date operators reject non-canonical zone names (e.g. "america/toronto") that Intl accepts,
// so the resolved canonical form is what gets stored.
export const resolveTimezone = (value: string): string | undefined => {
	try {
		return new Intl.DateTimeFormat("en-US", { timeZone: value }).resolvedOptions().timeZone;
	} catch {
		return undefined;
	}
};

export const timezoneValidation = z
	.string()
	.refine((v) => resolveTimezone(v) !== undefined, "Enter a valid IANA timezone (e.g. America/Toronto)")
	.transform((v) => resolveTimezone(v) as string);

// Hostname (FQDN) — labels of 1-63 alphanumerics/hyphens separated by dots,
// optionally prefixed with `_` for service labels (e.g. _dmarc, _imaps._tcp).
// No scheme, port, path, or whitespace. Total length ≤ 253. Kept in sync with
// the client-side regex in client/src/Validation/monitor.ts.
export const dnsHostnameRegex = /^(?=.{1,253}$)([a-zA-Z0-9_](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$/;

export const objectIdRegex = /^[0-9a-fA-F]{24}$/;
export const objectIdValidation = (message: string) => z.string().regex(objectIdRegex, message);

export const monitorIdValidation = objectIdValidation("Must be a valid monitor ID");
export const groupIdValidation = objectIdValidation("Group ID must be a valid id");

export const booleanCoercion = z
	.union([z.boolean(), z.enum(["true", "false"])], { error: "Expected true or false" })
	.transform((value) => value === true || value === "true");

export const roleValidator = (allowedRoles: UserRole[]) => {
	return z.array(z.custom<UserRole>()).refine((userRoles) => allowedRoles.some((role) => userRoles.includes(role)), {
		message: `You do not have the required authorization. Required roles: ${allowedRoles.join(", ")}`,
	});
};

export const refineSecretClear =
	(field: string, clearField: string) =>
	(body: Record<string, unknown>, ctx: z.RefinementCtx): void => {
		if (body[clearField] !== true) return;
		const value = body[field];
		if (typeof value !== "string" || value.trim() === "") return;
		ctx.addIssue({ code: "custom", path: [clearField], message: `Send ${field} or ${clearField}, not both` });
	};
