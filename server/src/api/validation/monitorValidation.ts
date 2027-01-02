import { z } from "zod";
import RE2 from "re2";
import {
	booleanCoercion,
	dnsHostnameRegex,
	dnsServerValidation,
	groupIdValidation,
	monitorIdValidation,
	objectIdRegex,
	objectIdValidation,
	refineSecretClear,
} from "./shared.js";
import { GeoContinents } from "@/domain/geo-checks/geo-check.type.js";
import {
	DnsRecordTypes,
	ForbiddenMonitorHeaderNameSet,
	HttpMethods,
	HttpStatusCodeSet,
	MONITOR_HEADER_NAME_MAX_LENGTH,
	MONITOR_HEADER_VALUE_MAX_LENGTH,
	MONITOR_HEADERS_MAX,
	MonitorMatchMethods,
	MonitorStatuses,
	MonitorTypes,
	PageSpeedStrategies,
	ProxyModes,
} from "@/domain/monitors/monitor.type.js";
import { DateRanges, SortOrders } from "@/types/query.js";
import { DOCKER_LOG_PAGE_DEFAULT, DOCKER_LOG_PAGE_MAX } from "@/domain/docker/docker-log.type.js";
import { isCaptureDockerUrl, isDockerPlainTcpUrl, isDockerSocketUrl, isDockerTlsUrl } from "@/utils/dockerHost.js";
import { X509Certificate } from "node:crypto";
import { keyMatchesCertificate, parseCertificates, parsePrivateKey } from "@/utils/pem.js";
import { monitorHeaderSchema, monitorResponseSchema } from "@/domain/monitors/monitor.schema.js";
import { HEARTBEAT_SLUG_MAX_LENGTH, HEARTBEAT_SLUG_PATTERN } from "@/domain/heartbeat/heartbeat.type.js";

const httpStatusCode = z.number().refine((code) => HttpStatusCodeSet.has(code), { message: "Must be a valid HTTP status code" });

const headerName = z
	.string()
	.max(MONITOR_HEADER_NAME_MAX_LENGTH)
	.regex(/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/, "Header name contains characters that are not allowed")
	.refine((name) => !ForbiddenMonitorHeaderNameSet.has(name.toLowerCase()), {
		message: "This header is managed by the request and cannot be set",
	});

const headerValue = z
	.string()
	.min(1, "Header value is required")
	.max(MONITOR_HEADER_VALUE_MAX_LENGTH)
	.regex(/^[\t\x20-\x7e]+$/, "Header value must be printable ASCII");

const refineUniqueHeaderNames = (headers: { key: string }[], ctx: z.RefinementCtx) => {
	const seen = new Set<string>();
	headers.forEach(({ key }, index) => {
		const name = key.toLowerCase();
		if (seen.has(name)) {
			ctx.addIssue({ code: "custom", path: [index, "key"], message: `Header "${key}" appears more than once` });
		}
		seen.add(name);
	});
};

const headersValidation = z
	.array(z.object({ key: headerName, value: headerValue }))
	.max(MONITOR_HEADERS_MAX)
	.superRefine(refineUniqueHeaderNames);
const editHeadersValidation = z
	.array(z.object({ key: headerName, value: z.literal("").or(headerValue) }))
	.max(MONITOR_HEADERS_MAX)
	.superRefine(refineUniqueHeaderNames);

// The client form submits proxyId: "" when no proxy is selected, set it to undefined
const proxyIdValidation = z
	.string()
	.optional()
	.transform((value) => (value === "" ? undefined : value))
	.refine((value) => value === undefined || objectIdRegex.test(value), { message: "Invalid proxy ID" });

export const getMonitorByIdParamValidation = z.object({
	monitorId: monitorIdValidation,
});

export const getMonitorByIdQueryValidation = z.object({
	status: booleanCoercion.optional(),
	sortOrder: z.enum(SortOrders).optional(),
	limit: z.coerce.number().optional(),
	dateRange: z.enum(DateRanges).default("recent"),
	numToDisplay: z.coerce.number().optional(),
	continent: z.union([z.enum(GeoContinents), z.array(z.enum(GeoContinents))]).optional(),
});

export const getMonitorsByTeamIdParamValidation = z.object({});

const toGroupId = (value: string | null) => {
	if (value === "") return null;
	return value;
};

const monitorGroupIdValidation = z
	.union([groupIdValidation, z.literal(""), z.null()])
	.transform(toGroupId)
	.optional()
	.describe("The id of the group the monitor is in, from list_groups. null or an empty value takes the monitor out of its group.");

const monitorGroupQuery = z
	.union([groupIdValidation, z.literal("")])
	.optional()
	.describe("Only monitors in the group with this id, from list_groups. An empty value returns monitors that are in no group.");

const tagIdValidation = objectIdValidation("Must be a valid tag ID");

const monitorTagsQuery = z
	.union([tagIdValidation, z.array(tagIdValidation)])
	.optional()
	.describe("Only monitors with at least one of the tags with these ids, from list_tags.");

export const getMonitorsByTeamIdQueryValidation = z.object({
	type: z.union([z.enum(MonitorTypes), z.array(z.enum(MonitorTypes))]).optional(),
	filter: z.union([z.string(), z.literal("")]).optional(),
	tags: monitorTagsQuery,
	group: monitorGroupQuery,
});

export const getMonitorGroupsByTeamIdQueryValidation = z.object({
	type: z.union([z.enum(MonitorTypes), z.array(z.enum(MonitorTypes))]).optional(),
	tags: monitorTagsQuery,
	filter: z.union([z.string(), z.literal("")]).optional(),
	field: z.string().optional(),
});

export const getMonitorsWithChecksQueryValidation = z.object({
	limit: z.coerce.number().int().min(1).max(100).optional(),
	page: z.coerce.number().int().min(0).optional(),
	rowsPerPage: z.coerce.number().int().min(1).max(100).optional(),
	filter: z.union([z.string(), z.literal("")]).optional(),
	field: z.string().optional(),
	order: z.enum(SortOrders).optional(),
	type: z.union([z.enum(MonitorTypes), z.array(z.enum(MonitorTypes))]).optional(),
	tags: monitorTagsQuery,
	group: monitorGroupQuery,
	explain: booleanCoercion.optional(),
});

export const getDashboardByTeamIdQueryValidation = z.object({
	limit: z.coerce.number().int().min(1).max(100).optional(),
	order: z.enum(SortOrders).optional(),
});

export const getCertificateParamValidation = z.object({
	monitorId: monitorIdValidation,
});

export const getDomainParamValidation = z.object({
	monitorId: monitorIdValidation,
});

const refineDnsHostname = (body: { type?: string; url?: string }, ctx: z.RefinementCtx) => {
	if (body.type === "dns" && body.url && !dnsHostnameRegex.test(body.url)) {
		ctx.addIssue({
			code: "custom",
			path: ["url"],
			message: "Enter a valid domain (e.g. www.example.com)",
		});
	}
};

const refineStrategyType = (body: { type?: string; strategy?: string }, ctx: z.RefinementCtx) => {
	if (body.strategy !== undefined && body.type !== undefined && body.type !== "pagespeed") {
		ctx.addIssue({
			code: "custom",
			path: ["strategy"],
			message: "Strategy is only valid for pagespeed monitors",
		});
	}
};

const refineHeadersType = (body: { type?: string; headers?: unknown[] }, ctx: z.RefinementCtx) => {
	if (!body.headers?.length || body.type === undefined || body.type === "http") return;
	ctx.addIssue({
		code: "custom",
		path: ["headers"],
		message: "Request headers are only valid for http monitors",
	});
};

// The regex is executed at check time with RE2, reject patterns RE2 won't accept
const refineRegexPattern = (body: { matchMethod?: string; expectedValue?: string }, ctx: z.RefinementCtx) => {
	if (body.matchMethod !== "regex" || !body.expectedValue) return;
	try {
		new RE2(body.expectedValue);
	} catch {
		ctx.addIssue({
			code: "custom",
			path: ["expectedValue"],
			message: "Invalid regex pattern. Backreferences and lookahead/lookbehind are not supported.",
		});
	}
};

const refineHeadMatching = (body: { method?: string; useAdvancedMatching?: boolean; jsonPath?: string }, ctx: z.RefinementCtx) => {
	if (body.method === "HEAD" && (body.useAdvancedMatching === true || (body.jsonPath ?? "") !== "")) {
		ctx.addIssue({
			code: "custom",
			path: ["method"],
			message: "HEAD requests have no response body, so they cannot use advanced matching or a JSON path",
		});
	}
};

const refineProxySelection = (body: { proxyMode?: string; proxyId?: string }, ctx: z.RefinementCtx) => {
	if (body.proxyMode === "custom" && !body.proxyId) {
		ctx.addIssue({
			code: "custom",
			path: ["proxyId"],
			message: "A proxy must be selected when proxy mode is custom",
		});
	}
};

const refineDockerUrl = (data: { type?: string; url?: string }, ctx: z.RefinementCtx) => {
	if (data.type !== "docker" || data.url === undefined) return;
	if (!isDockerSocketUrl(data.url) && !isDockerTlsUrl(data.url) && !isCaptureDockerUrl(data.url)) {
		ctx.addIssue({
			code: "custom",
			path: ["url"],
			message: "Docker host must be a socket path, a TLS daemon URL, or a Capture /metrics/docker endpoint",
		});
	}
};

// Edits are checked in the monitor service against the stored secret, since the body may omit either the url or the secret.
const refineCaptureSecret = (data: { type?: string; url?: string; secret?: string }, ctx: z.RefinementCtx) => {
	if (data.type !== "docker" || !isCaptureDockerUrl(data.url)) return;
	if (!data.secret?.trim()) ctx.addIssue({ code: "custom", path: ["secret"], message: "Capture API secret is required" });
};

// Edit is a partial update, so only reject a url that is sent empty
const refineUrlRequired = (mode: "create" | "edit") => (data: { type?: string; url?: string }, ctx: z.RefinementCtx) => {
	if (data.type === undefined || data.type === "heartbeat") return;
	if (mode === "edit" && data.url === undefined) return;
	if (!data.url?.trim()) ctx.addIssue({ code: "custom", path: ["url"], message: "URL is required" });
};

const refineHeartbeat = (data: { type?: string; geoCheckEnabled?: boolean; proxyMode?: string }, ctx: z.RefinementCtx) => {
	if (data.type !== "heartbeat") return;
	if (data.geoCheckEnabled)
		ctx.addIssue({
			code: "custom",
			path: ["geoCheckEnabled"],
			message: "Geo checks are not supported for heartbeat monitors",
		});
	if (data.proxyMode === "custom")
		ctx.addIssue({
			code: "custom",
			path: ["proxyMode"],
			message: "Proxies are not supported for heartbeat monitors",
		});
};

const refineHeartbeatSlugRequired = (data: { type?: string; heartbeatSlug?: string }, ctx: z.RefinementCtx) => {
	if (data.type !== "heartbeat") return;
	if (!data.heartbeatSlug) {
		ctx.addIssue({
			code: "custom",
			path: ["heartbeatSlug"],
			message: "A slug is required for heartbeat monitors",
		});
	}
};

type DockerTlsFields = {
	type?: string;
	url?: string;
	ignoreTlsErrors?: boolean;
	dockerTlsEnabled?: boolean;
	dockerTlsCa?: string;
	dockerTlsCert?: string;
	dockerTlsKey?: string;
};

const refineDockerTls = (mode: "create" | "edit") => (data: DockerTlsFields, ctx: z.RefinementCtx) => {
	if (data.type !== "docker" || !isDockerTlsUrl(data.url)) return;
	const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });

	if (isDockerPlainTcpUrl(data.url, data.dockerTlsEnabled)) return;
	if (data.dockerTlsEnabled === false) {
		issue("dockerTlsEnabled", "TLS can only be turned off for a tcp:// Docker host");
		return;
	}

	if (!data.dockerTlsCert) issue("dockerTlsCert", "TLS certificate is required for a TLS Docker host");

	if (mode === "create" && !data.dockerTlsKey) issue("dockerTlsKey", "TLS key is required for a TLS Docker host");

	if (!data.ignoreTlsErrors && !data.dockerTlsCa) issue("dockerTlsCa", "CA certificate is required unless TLS errors are ignored");

	let certificate: X509Certificate | undefined;

	try {
		if (data.dockerTlsCa) parseCertificates(data.dockerTlsCa);
	} catch (error: unknown) {
		issue("dockerTlsCa", error instanceof Error ? error.message : "Docker TLS CA error");
	}

	try {
		if (data.dockerTlsCert) [certificate] = parseCertificates(data.dockerTlsCert);
	} catch (error) {
		issue("dockerTlsCert", error instanceof Error ? error.message : "Docker TLS cert error");
	}

	try {
		if (data.dockerTlsKey) {
			const key = parsePrivateKey(data.dockerTlsKey);
			if (certificate && !keyMatchesCertificate(key, certificate)) issue("dockerTlsKey", "Key does not match certificate");
		}
	} catch (error: unknown) {
		issue("dockerTlsKey", error instanceof Error ? error.message : "Docker TLS key error");
	}
};

// The TLS fields are read against the host they apply to, so an edit that sends any of them must also send the type and url.
const refineDockerTlsTarget = (data: DockerTlsFields, ctx: z.RefinementCtx) => {
	const tlsFields = [data.dockerTlsEnabled, data.dockerTlsCa, data.dockerTlsCert, data.dockerTlsKey];
	if (tlsFields.every((field) => field === undefined)) return;
	if (data.type === undefined) ctx.addIssue({ code: "custom", path: ["type"], message: "Type is required when Docker TLS fields are sent" });
	if (data.url === undefined) ctx.addIssue({ code: "custom", path: ["url"], message: "URL is required when Docker TLS fields are sent" });
};

export const createMonitorBodyValidation = z
	.object({
		_id: z.string().optional(),
		name: z.string().min(1, "Name is required"),
		description: z.union([z.string(), z.literal("")]).optional(),
		type: z.enum(MonitorTypes, "Invalid monitor type"),
		statusWindowSize: z.number().min(1).max(20).default(5),
		statusWindowThreshold: z.number().min(1).max(100).default(60),
		url: z.string().default(""),
		ignoreTlsErrors: z.boolean().default(false),
		proxyMode: z.enum(ProxyModes).default("inherit"),
		proxyId: proxyIdValidation,
		useAdvancedMatching: z.boolean().default(false),
		port: z.number().optional(),
		isActive: z.boolean().optional(),
		interval: z.number().optional(),
		cpuAlertThreshold: z.number().optional(),
		memoryAlertThreshold: z.number().optional(),
		diskAlertThreshold: z.number().optional(),
		tempAlertThreshold: z.number().optional(),
		notifications: z.array(z.string()).optional(),
		tags: z.array(z.string()).optional(),
		customUpCodes: z.array(httpStatusCode).default([]),
		secret: z.string().optional(),
		headers: headersValidation.optional(),
		jsonPath: z.union([z.string(), z.literal("")]).optional(),
		expectedValue: z.union([z.string(), z.literal("")]).optional(),
		matchMethod: z.union([z.enum(MonitorMatchMethods), z.literal("")]).optional(),
		method: z.enum(HttpMethods).optional(),
		gameId: z.union([z.string(), z.literal("")]).optional(),
		grpcServiceName: z.union([z.string(), z.literal("")]).default(""),
		strategy: z.enum(PageSpeedStrategies).optional(),
		selectedDisks: z.array(z.string()).optional(),
		groupId: monitorGroupIdValidation,
		geoCheckEnabled: z.boolean().optional(),
		geoCheckLocations: z.array(z.enum(GeoContinents)).optional(),
		geoCheckInterval: z.number().min(300000).optional(),
		dockerLogsEnabled: z.boolean().optional(),
		dockerAlertOnStopped: z.boolean().optional(),
		dockerAlertOnUnhealthy: z.boolean().optional(),
		dockerTlsEnabled: z.boolean().optional(),
		dockerTlsCa: z.union([z.string(), z.literal("")]).optional(),
		dockerTlsCert: z.union([z.string(), z.literal("")]).optional(),
		dockerTlsKey: z.union([z.string(), z.literal("")]).optional(),
		dnsServer: dnsServerValidation.optional(),
		dnsRecordType: z.enum(DnsRecordTypes).optional(),
		heartbeatSlug: z
			.string()
			.max(HEARTBEAT_SLUG_MAX_LENGTH)
			.regex(HEARTBEAT_SLUG_PATTERN, "Use lowercase letters, numbers and single hyphens")
			.optional(),
	})
	.superRefine(refineDnsHostname)
	.superRefine(refineStrategyType)
	.superRefine(refineHeadMatching)
	.superRefine(refineRegexPattern)
	.superRefine(refineProxySelection)
	.superRefine(refineDockerUrl)
	.superRefine(refineCaptureSecret)
	.superRefine(refineDockerTls("create"))
	.superRefine(refineUrlRequired("create"))
	.superRefine(refineHeartbeat)
	.superRefine(refineHeartbeatSlugRequired)
	.superRefine(refineHeadersType);

export const editMonitorBodyValidation = z
	.object({
		name: z.string().optional(),
		type: z.enum(MonitorTypes).optional(),
		url: z.string().optional(),
		statusWindowSize: z.number().min(1).max(20).optional(),
		statusWindowThreshold: z.number().min(1).max(100).optional(),
		description: z.union([z.string(), z.literal("")]).optional(),
		interval: z.number().optional(),
		notifications: z.array(z.string()).optional(),
		tags: z.array(z.string()).optional(),
		customUpCodes: z.array(httpStatusCode).optional(),
		secret: z.string().optional(),
		clearSecret: z.boolean().optional(),
		headers: editHeadersValidation.optional(),
		ignoreTlsErrors: z.boolean().optional(),
		proxyMode: z.enum(ProxyModes).optional(),
		proxyId: proxyIdValidation,
		useAdvancedMatching: z.boolean().optional(),
		jsonPath: z.union([z.string(), z.literal("")]).optional(),
		expectedValue: z.union([z.string(), z.literal("")]).optional(),
		matchMethod: z.union([z.enum(MonitorMatchMethods), z.literal("")]).optional(),
		method: z.enum(HttpMethods).optional(),
		port: z.number().min(1).max(65535).optional(),
		cpuAlertThreshold: z.number().optional(),
		memoryAlertThreshold: z.number().optional(),
		diskAlertThreshold: z.number().optional(),
		tempAlertThreshold: z.number().optional(),
		gameId: z.union([z.string(), z.literal("")]).optional(),
		grpcServiceName: z.union([z.string(), z.literal("")]).optional(),
		strategy: z.enum(PageSpeedStrategies).optional(),
		selectedDisks: z.array(z.string()).optional(),
		groupId: monitorGroupIdValidation,
		geoCheckEnabled: z.boolean().optional(),
		geoCheckLocations: z.array(z.enum(GeoContinents)).optional(),
		geoCheckInterval: z.number().min(300000).optional(),
		dockerLogsEnabled: z.boolean().optional(),
		dockerAlertOnStopped: z.boolean().optional(),
		dockerAlertOnUnhealthy: z.boolean().optional(),
		dockerTlsEnabled: z.boolean().optional(),
		dockerTlsCa: z.union([z.string(), z.literal("")]).optional(),
		dockerTlsCert: z.union([z.string(), z.literal("")]).optional(),
		dockerTlsKey: z.union([z.string(), z.literal("")]).optional(),
		dnsServer: dnsServerValidation.optional(),
		dnsRecordType: z.enum(DnsRecordTypes).optional(),
		heartbeatSlug: z
			.string()
			.max(HEARTBEAT_SLUG_MAX_LENGTH)
			.regex(HEARTBEAT_SLUG_PATTERN, "Use lowercase letters, numbers and single hyphens")
			.optional(),
	})
	.superRefine(refineDnsHostname)
	.superRefine(refineStrategyType)
	.superRefine(refineHeadMatching)
	.superRefine(refineRegexPattern)
	.superRefine(refineProxySelection)
	.superRefine(refineDockerUrl)
	.superRefine(refineDockerTlsTarget)
	.superRefine(refineDockerTls("edit"))
	.superRefine(refineUrlRequired("edit"))
	.superRefine(refineHeartbeat)
	.superRefine(refineHeadersType)
	.superRefine(refineSecretClear("secret", "clearSecret"));

export const pauseMonitorParamValidation = z.object({
	monitorId: monitorIdValidation,
});

const bulkMonitorIdsValidation = z
	.array(monitorIdValidation)
	.min(1, "At least one monitor ID is required")
	.max(100, "Cannot bulk update more than 100 monitors at once");

export const bulkPauseMonitorBodyValidation = z.object({
	monitorIds: bulkMonitorIdsValidation,
	pause: z.boolean(),
});

export const bulkDeleteMonitorBodyValidation = z.object({
	monitorIds: bulkMonitorIdsValidation,
});

export const getUptimeDetailsByIdParamValidation = z.object({
	monitorId: monitorIdValidation,
});

export const getUptimeDetailsByIdQueryValidation = z.object({
	dateRange: z.enum(DateRanges),
});

const importedMonitorSchema = z
	.object({
		id: z.string().optional(),
		userId: z.string().optional(),
		teamId: z.string().optional(),
		name: z.string().min(1, "Name is required"),
		description: z.union([z.string(), z.literal("")]).optional(),
		status: z.enum(MonitorStatuses).default("initializing"),
		statusWindow: z.array(z.boolean()).default([]),
		statusWindowSize: z.number().min(1).max(20).default(5),
		statusWindowThreshold: z.number().min(1).max(100).default(60),
		type: z.enum(MonitorTypes, "Invalid monitor type"),
		ignoreTlsErrors: z.boolean().default(false),
		proxyMode: z.enum(ProxyModes).default("inherit"),
		proxyId: proxyIdValidation,
		useAdvancedMatching: z.boolean().default(false),
		jsonPath: z.union([z.string(), z.literal("")]).optional(),
		expectedValue: z.union([z.string(), z.literal("")]).optional(),
		matchMethod: z.union([z.enum(MonitorMatchMethods), z.literal("")]).optional(),
		method: z.enum(HttpMethods).optional().default("GET"),
		url: z.string().default(""),
		port: z.number().optional(),
		isActive: z.boolean().default(true),
		interval: z.number().default(60000),
		uptimePercentage: z.number().optional(),
		notifications: z.array(z.string()).default([]),
		tags: z.array(z.string()).default([]),
		customUpCodes: z.array(httpStatusCode).default([]),
		secret: z.string().optional(),
		headers: headersValidation.default([]),
		cpuAlertThreshold: z.number().default(100),
		cpuAlertCounter: z.number().default(5),
		memoryAlertThreshold: z.number().default(100),
		memoryAlertCounter: z.number().default(5),
		diskAlertThreshold: z.number().default(100),
		diskAlertCounter: z.number().default(5),
		tempAlertThreshold: z.number().default(100),
		tempAlertCounter: z.number().default(5),
		selectedDisks: z.array(z.string()).default([]),
		gameId: z.union([z.string(), z.literal("")]).optional(),
		grpcServiceName: z.union([z.string(), z.literal("")]).default(""),
		strategy: z.enum(PageSpeedStrategies).optional(),
		geoCheckEnabled: z.boolean().default(false),
		geoCheckLocations: z.array(z.enum(GeoContinents)).default([]),
		geoCheckInterval: z.number().min(300000).default(300000),
		dockerLogsEnabled: z.boolean().default(false),
		dockerAlertOnStopped: z.boolean().default(false),
		dockerAlertOnUnhealthy: z.boolean().default(false),
		dockerTlsEnabled: z.boolean().optional(),
		dockerTlsCa: z.union([z.string(), z.literal("")]).optional(),
		dockerTlsCert: z.union([z.string(), z.literal("")]).optional(),
		dockerTlsKey: z.union([z.string(), z.literal("")]).optional(),
		dnsServer: dnsServerValidation.optional(),
		dnsRecordType: z.enum(DnsRecordTypes).optional(),
		heartbeatSlug: z
			.string()
			.max(HEARTBEAT_SLUG_MAX_LENGTH)
			.regex(HEARTBEAT_SLUG_PATTERN, "Use lowercase letters, numbers and single hyphens")
			.optional(),
		createdAt: z.string().optional(),
		updatedAt: z.string().optional(),
	})
	.superRefine(refineDnsHostname)
	.superRefine(refineStrategyType)
	.superRefine(refineHeadMatching)
	.superRefine(refineRegexPattern)
	.superRefine(refineProxySelection)
	.superRefine(refineDockerUrl)
	.superRefine(refineCaptureSecret)
	.superRefine(refineDockerTls("create"))
	.superRefine(refineUrlRequired("create"))
	.superRefine(refineHeartbeat)
	.superRefine(refineHeadersType);

export const importMonitorsBodyValidation = z.object({
	monitors: z.array(importedMonitorSchema).min(1, "At least one monitor is required"),
});

export type ImportedMonitor = z.output<typeof importedMonitorSchema>;

export const getHardwareDetailsByIdParamValidation = z.object({
	monitorId: monitorIdValidation,
});

export const getHardwareDetailsByIdQueryValidation = z.object({
	dateRange: z.enum(DateRanges).default("recent"),
});

export const getDockerDetailsByIdParamValidation = z.object({ monitorId: monitorIdValidation });
export const getDockerDetailsByIdQueryValidation = z.object({ dateRange: z.enum(DateRanges).default("recent") });

export const getDockerContainerNameParamValidation = z.object({
	monitorId: monitorIdValidation,
	containerName: z.string().min(1, "Container name is required"),
});
export const getDockerContainerByNameQueryValidation = z.object({ dateRange: z.enum(DateRanges).default("recent") });

const isoToDate = z.iso.datetime().transform((v) => new Date(v));
export const getDockerContainerLogsQueryValidation = z
	.object({
		before: isoToDate.optional(),
		after: isoToDate.optional(),
		limit: z.coerce.number().int().min(1).max(DOCKER_LOG_PAGE_MAX).default(DOCKER_LOG_PAGE_DEFAULT),
	})
	.superRefine((query, ctx) => {
		if (query.before && query.after) {
			ctx.addIssue({
				code: "custom",
				message: "Specify either before or after, not both",
				path: ["after"],
			});
		}
	});

//****************************************
// Response schemas
//****************************************

export const monitorListResponseSchema = z.array(monitorResponseSchema);

export const exportedMonitorListResponseSchema = z.array(
	monitorResponseSchema.and(
		z.object({ secret: z.string().optional(), headers: z.array(monitorHeaderSchema).optional(), dockerTlsKey: z.string().optional() })
	)
);

export const bulkPauseResponseSchema = z.object({
	monitors: z.array(monitorResponseSchema),
	failedCount: z.number(),
});

export const bulkDeleteResponseSchema = z.object({
	deletedCount: z.number(),
	failedCount: z.number(),
});

export const certificateResponseSchema = z.object({
	certificateDate: z.string().nullable(),
});

export const domainResponseSchema = z.object({
	domain: z.string().nullable(),
	expiryDate: z.string().nullable(),
});

export const updateNotificationsResponseSchema = z.object({
	modifiedCount: z.number(),
});

export const demoMonitorsResponseSchema = z.number();

export const importMonitorsResponseSchema = z.object({
	imported: z.number(),
	errors: z.array(z.string()),
});
