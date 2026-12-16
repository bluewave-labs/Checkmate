import { z } from "zod";
import type { FieldPath } from "react-hook-form";
import { GeoContinents } from "@/Types/GeoCheck";
import {
	DnsRecordTypes,
	HttpMethods,
	PageSpeedStrategies,
	ProxyModes,
	MIN_MONITOR_INTERVAL_MS,
	MONITOR_HEADERS_MAX,
	MONITOR_HEADER_NAME_MAX_LENGTH,
	MONITOR_HEADER_VALUE_MAX_LENGTH,
	ForbiddenMonitorHeaderNames,
	type MonitorType,
} from "@/Types/Monitor";
import { ALL_HTTP_STATUS_CODES } from "@/Utils/statusCode";
import { hostnamePattern } from "@/Validation/patterns";
import { HEARTBEAT_SLUG_MAX_LENGTH, HEARTBEAT_SLUG_PATTERN } from "@/Utils/heartbeat";

// Wizard step a field is validated on. Attached inline to each field below so
// the grouping lives next to the field definition; unannotated fields default
// to step 0. Read via `stepFieldsFor`.
export const monitorStepRegistry = z.registry<{ step: number }>();

// URL schema with custom error message
const urlSchema = z.url({ message: "Please enter a valid URL" });

// Common base schema for all monitor types
const baseSchema = z.object({
	name: z
		.string()
		.min(1, "Monitor name is required")
		.max(50, "Monitor name must be at most 50 characters"),
	description: z.string().optional(),
	interval: z
		.number()
		.int("Interval must be a whole number of milliseconds")
		.min(MIN_MONITOR_INTERVAL_MS, "Interval must be at least 10 seconds")
		.register(monitorStepRegistry, { step: 1 }),
	notifications: z.array(z.string()).register(monitorStepRegistry, { step: 1 }),
	tags: z.array(z.string()).register(monitorStepRegistry, { step: 1 }),
	group: z
		.string()
		.trim()
		.max(50, "Group name must be at most 50 characters")
		.optional()
		.register(monitorStepRegistry, { step: 1 }),
	statusWindowSize: z
		.number({ message: "Status window size is required" })
		.min(1, "Status window size must be at least 1")
		.max(25, "Status window size must be at most 25")
		.register(monitorStepRegistry, { step: 1 }),
	statusWindowThreshold: z
		.number({ message: "Threshold percentage is required" })
		.min(1, "Incident percentage must be at least 1")
		.max(100, "Incident percentage must be at most 100")
		.register(monitorStepRegistry, { step: 1 }),
});

// Geo-distributed check fields. Only http and ping support geo checks
// (GeoCheckSupportedTypes), so these live on those schemas rather than the base
// — that way each type's step count is exactly what its own fields declare.
const geoCheckFields = {
	geoCheckEnabled: z.boolean().optional().register(monitorStepRegistry, { step: 2 }),
	geoCheckLocations: z
		.array(z.enum(GeoContinents))
		.optional()
		.register(monitorStepRegistry, { step: 2 }),
	geoCheckInterval: z
		.number()
		.min(300000, "Interval must be at least 5 minutes")
		.optional()
		.register(monitorStepRegistry, { step: 2 }),
};

// HTTP monitor schema
const httpStatusCodeSet = new Set(ALL_HTTP_STATUS_CODES.map((c) => c.id));
const httpStatusCode = z.number().refine((code) => httpStatusCodeSet.has(code), {
	message: "Must be a valid HTTP status code",
});

const forbiddenHeaderNameSet = new Set<string>(ForbiddenMonitorHeaderNames);

const headerName = z
	.string()
	.min(1, "Header name is required")
	.max(
		MONITOR_HEADER_NAME_MAX_LENGTH,
		`Header name must be at most ${MONITOR_HEADER_NAME_MAX_LENGTH} characters`
	)
	.regex(
		/^[!#$%&'*+\-.^_`|~0-9A-Za-z]*$/,
		"Header name contains characters that are not allowed"
	)
	.refine((name) => !forbiddenHeaderNameSet.has(name.toLowerCase()), {
		message: "This header is managed by the request and cannot be set",
	});

const headerValue = z
	.string()
	.max(
		MONITOR_HEADER_VALUE_MAX_LENGTH,
		`Header value must be at most ${MONITOR_HEADER_VALUE_MAX_LENGTH} characters`
	)
	.regex(/^[\t\x20-\x7e]*$/, "Header value must be printable ASCII");

const refineUniqueHeaderNames = (headers: { key: string }[], ctx: z.RefinementCtx) => {
	const seen = new Set<string>();
	headers.forEach(({ key }, index) => {
		const name = key.toLowerCase();
		if (name === "") return;
		if (seen.has(name)) {
			ctx.addIssue({
				code: "custom",
				path: [index, "key"],
				message: "Header name appears more than once",
			});
		}
		seen.add(name);
	});
};

const headersSchema = z
	.array(z.object({ key: headerName, value: headerValue }))
	.max(MONITOR_HEADERS_MAX, `A monitor can have at most ${MONITOR_HEADERS_MAX} headers`)
	.superRefine(refineUniqueHeaderNames);

const httpSchema = baseSchema.extend({
	type: z.literal("http"),
	url: urlSchema,
	proxyMode: z.enum(ProxyModes),
	// The form uses "" for "no proxy selected". drop it from the payload so the
	// server never receives an empty ObjectId
	proxyId: z
		.string()
		.transform((value) => (value === "" ? undefined : value))
		.optional(),
	method: z.enum(HttpMethods).optional().register(monitorStepRegistry, { step: 2 }),
	ignoreTlsErrors: z.boolean().register(monitorStepRegistry, { step: 2 }),
	useAdvancedMatching: z.boolean().register(monitorStepRegistry, { step: 2 }),
	matchMethod: z
		.enum(["equal", "include", "regex", ""])
		.optional()
		.register(monitorStepRegistry, { step: 2 }),
	expectedValue: z.string().optional().register(monitorStepRegistry, { step: 2 }),
	jsonPath: z.string().optional().register(monitorStepRegistry, { step: 2 }),
	customUpCodes: z
		.array(httpStatusCode)
		.optional()
		.register(monitorStepRegistry, { step: 2 }),
	headers: headersSchema.optional().register(monitorStepRegistry, { step: 2 }),
	headerKeys: z.array(z.string()).optional(),
	...geoCheckFields,
});

// Ping monitor schema
const pingSchema = baseSchema.extend({
	type: z.literal("ping"),
	url: z.string().min(1, "Host is required"),
	...geoCheckFields,
});

// Port monitor schema
const portSchema = baseSchema.extend({
	type: z.literal("port"),
	url: z.string().min(1, "Host is required"),
	port: z
		.number()
		.min(1, "Port must be at least 1")
		.max(65535, "Port must be at most 65535"),
});

// Docker monitor schema. The URL forms mirror the Docker source helpers in
// server/src/utils/dockerHost.ts.
const dockerTlsUrlRegex = /^(tcp|https):\/\/([^/\s:]+)(?::(\d+))?\/?$/;
const dockerSocketUrlRegex = /^(?:unix:\/\/\/\S+|\/\S+)$/;

export const isDockerTlsUrl = (url: string | undefined): boolean =>
	dockerTlsUrlRegex.test(url?.trim() ?? "");

export const isDockerTcpUrl = (url: string | undefined): boolean =>
	dockerTlsUrlRegex.exec(url?.trim() ?? "")?.[1] === "tcp";

export const usesDockerTls = (
	url: string | undefined,
	dockerTlsEnabled: boolean
): boolean => isDockerTlsUrl(url) && (dockerTlsEnabled || !isDockerTcpUrl(url));

export const isCaptureDockerUrl = (url: string | undefined): boolean => {
	try {
		const parsed = new URL(url?.trim() ?? "");
		const pathname = parsed.pathname.replace(/\/+$/, "");
		return (
			(parsed.protocol === "http:" || parsed.protocol === "https:") &&
			pathname.endsWith("/metrics/docker")
		);
	} catch {
		return false;
	}
};

const dockerSchema = baseSchema.extend({
	type: z.literal("docker"),
	url: z
		.string()
		.min(1, "Docker host URL is required")
		.refine(
			(url) =>
				dockerSocketUrlRegex.test(url.trim()) ||
				isDockerTlsUrl(url) ||
				isCaptureDockerUrl(url),
			"Docker host must be a socket path, a TLS daemon URL, or a Capture /metrics/docker endpoint"
		),
	secret: z.string(),
	secretSet: z.boolean(),
	ignoreTlsErrors: z.boolean(),
	dockerTlsEnabled: z.boolean(),
	dockerTlsCa: z.string(),
	dockerTlsCert: z.string(),
	// blank on edit keeps the stored key.
	dockerTlsKey: z.string(),
	// Read only mirror of the server flag, stripped on submit
	dockerTlsKeySet: z.boolean(),
	dockerLogsEnabled: z.boolean().register(monitorStepRegistry, { step: 1 }),
	dockerAlertOnStopped: z.boolean().register(monitorStepRegistry, { step: 1 }),
	dockerAlertOnUnhealthy: z.boolean().register(monitorStepRegistry, { step: 1 }),
});

// Game server monitor schema
const gameSchema = baseSchema.extend({
	type: z.literal("game"),
	url: z.string().min(1, "Host is required"),
	port: z
		.number()
		.min(1, "Port must be at least 1")
		.max(65535, "Port must be at most 65535"),
	gameId: z.string().min(1, "Game type is required"),
});

// gRPC monitor schema
const grpcSchema = baseSchema.extend({
	type: z.literal("grpc"),
	url: z.string().min(1, "Host is required"),
	port: z
		.number()
		.min(1, "Port must be at least 1")
		.max(65535, "Port must be at most 65535"),
	grpcServiceName: z.string().optional(),
	ignoreTlsErrors: z.boolean().register(monitorStepRegistry, { step: 2 }),
});

// PageSpeed monitor schema
const pagespeedSchema = baseSchema.extend({
	type: z.literal("pagespeed"),
	url: urlSchema,
	strategy: z.enum(PageSpeedStrategies),
});

// Hardware/Infrastructure monitor schema
const hardwareSchema = baseSchema.extend({
	type: z.literal("hardware"),
	url: urlSchema,
	secret: z.string(),
	secretSet: z.boolean(),
	cpuAlertThreshold: z
		.number()
		.min(0, "CPU threshold must be at least 0")
		.max(100, "CPU threshold must be at most 100")
		.register(monitorStepRegistry, { step: 1 }),
	memoryAlertThreshold: z
		.number()
		.min(0, "Memory threshold must be at least 0")
		.max(100, "Memory threshold must be at most 100")
		.register(monitorStepRegistry, { step: 1 }),
	diskAlertThreshold: z
		.number()
		.min(0, "Disk threshold must be at least 0")
		.max(100, "Disk threshold must be at most 100")
		.register(monitorStepRegistry, { step: 1 }),
	tempAlertThreshold: z
		.number()
		.min(0, "Temperature threshold must be at least 0")
		.max(150, "Temperature threshold must be at most 150")
		.register(monitorStepRegistry, { step: 1 }),
	selectedDisks: z.array(z.string()),
});

// WebSocket monitor schema
const websocketSchema = baseSchema.extend({
	type: z.literal("websocket"),
	url: z.string().min(1, "WebSocket URL is required"),
	ignoreTlsErrors: z.boolean().register(monitorStepRegistry, { step: 2 }),
});

// DNS monitor schema
const dnsSchema = baseSchema.extend({
	type: z.literal("dns"),
	url: z
		.string()
		.min(1, "Domain is required")
		.regex(hostnamePattern, "Enter a valid domain (e.g. www.example.com)"),
	dnsServer: z
		.string()
		.min(1, "DNS server is required")
		.refine(
			(v) => z.ipv4().safeParse(v).success || z.ipv6().safeParse(v).success,
			"Enter a valid IPv4 or IPv6 address (e.g. 8.8.8.8)"
		),
	dnsRecordType: z.enum(DnsRecordTypes),
});

const heartbeatSchema = baseSchema.extend({
	type: z.literal("heartbeat"),
	url: z.string(),
	heartbeatSlug: z
		.string()
		.min(1, "Slug is required")
		.max(
			HEARTBEAT_SLUG_MAX_LENGTH,
			`Slug must be at most ${HEARTBEAT_SLUG_MAX_LENGTH} characters`
		)
		.regex(HEARTBEAT_SLUG_PATTERN, "Use lowercase letters, numbers and single hyphens"),
});

// Discriminated union of all monitor types
const monitorSchemaUnion = z.discriminatedUnion("type", [
	httpSchema,
	pingSchema,
	portSchema,
	dockerSchema,
	gameSchema,
	grpcSchema,
	pagespeedSchema,
	hardwareSchema,
	websocketSchema,
	dnsSchema,
	heartbeatSchema,
]);

// Mirrors the server's refineProxySelection and refineDockerTls
// (monitorValidation.ts). PEM contents are only parsed on the server.
export const monitorSchema = monitorSchemaUnion.superRefine((data, ctx) => {
	if (data.type === "http" && data.proxyMode === "custom" && !data.proxyId) {
		ctx.addIssue({
			code: "custom",
			path: ["proxyId"],
			message: "A proxy must be selected when proxy mode is custom",
		});
	}

	if (data.type === "http") {
		const stored = new Set((data.headerKeys ?? []).map((key) => key.toLowerCase()));
		data.headers?.forEach((header, index) => {
			if (header.value === "" && !stored.has(header.key.toLowerCase())) {
				ctx.addIssue({
					code: "custom",
					path: ["headers", index, "value"],
					message: "Header value is required",
				});
			}
		});
	}

	if (data.type === "hardware" && !data.secretSet && !data.secret.trim()) {
		ctx.addIssue({
			code: "custom",
			path: ["secret"],
			message: "Secret is required",
		});
	}

	if (
		data.type === "docker" &&
		isCaptureDockerUrl(data.url) &&
		!data.secretSet &&
		!data.secret.trim()
	) {
		ctx.addIssue({
			code: "custom",
			path: ["secret"],
			message: "Capture API secret is required",
		});
	}

	if (data.type === "docker" && usesDockerTls(data.url, data.dockerTlsEnabled)) {
		if (!data.dockerTlsCert.trim()) {
			ctx.addIssue({
				code: "custom",
				path: ["dockerTlsCert"],
				message: "Client certificate is required for a TLS Docker host",
			});
		}
		if (!data.dockerTlsKeySet && !data.dockerTlsKey.trim()) {
			ctx.addIssue({
				code: "custom",
				path: ["dockerTlsKey"],
				message: "Client key is required for a TLS Docker host",
			});
		}
		if (!data.ignoreTlsErrors && !data.dockerTlsCa.trim()) {
			ctx.addIssue({
				code: "custom",
				path: ["dockerTlsCa"],
				message: "CA certificate is required unless TLS errors are ignored",
			});
		}
	}
});

export type MonitorFormData = z.infer<typeof monitorSchema>;

const optionForType = (type: MonitorType) =>
	monitorSchemaUnion.options.find((o) => o.shape.type.value === type);

// The step each field of a type is validated on, from the per-field
// `monitorStepRegistry` metadata (unannotated fields default to step 0).
const fieldStepsFor = (
	type: MonitorType
): [name: FieldPath<MonitorFormData>, step: number][] =>
	Object.entries(optionForType(type)?.shape ?? {}).map(([name, field]) => [
		name as FieldPath<MonitorFormData>,
		monitorStepRegistry.get(field)?.step ?? 0,
	]);

// The selected type's fields that belong to a given wizard step. Derived from
// the schema so it can't drift from the field definitions.
export const stepFieldsFor = (
	type: MonitorType,
	step: number
): FieldPath<MonitorFormData>[] =>
	fieldStepsFor(type)
		.filter(([, fieldStep]) => fieldStep === step)
		.map(([name]) => name);

// Number of wizard steps a type has, derived from the highest step its fields
// declare. A type with no step-2 fields is a 2-step form, and so on.
export const monitorStepCount = (type: MonitorType): number =>
	Math.max(0, ...fieldStepsFor(type).map(([, step]) => step)) + 1;

// Type-specific schemas exported for individual use
export {
	httpSchema,
	pingSchema,
	portSchema,
	dockerSchema,
	gameSchema,
	grpcSchema,
	pagespeedSchema,
	hardwareSchema,
	websocketSchema,
};
