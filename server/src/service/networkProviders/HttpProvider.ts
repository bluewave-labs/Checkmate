import {
	type BeforeRedirectHook,
	type BeforeRetryHook,
	type Options,
	type PlainResponse,
	type RequestPromise,
	type Got,
	type HandlerFunction,
	HTTPError,
	RequestError,
} from "got";
import { IAdvancedMatcher } from "@/service/networkProviders/AdvancedMatcher.js";
import { IStatusProvider } from "@/service/networkProviders/IStatusProvider.js";
import { HttpStatusPayload } from "@/types/network.js";
import { MonitorStatusResponse } from "@/types/network.js";
import { Agent as HttpsAgent } from "https";
import { Agent as HttpAgent } from "http";
import { Monitor, MonitorHeader, MonitorType } from "@/domain/monitors/monitor.type.js";
import { isStatusUp, peerAnsweredFromError } from "@/service/networkProviders/utils.js";
import { NETWORK_ERROR } from "@/types/network.js";
import { CookieJar } from "tough-cookie";
import { HttpProxyAgent, HttpsProxyAgent } from "hpagent";
import { CheckContext } from "@/types/network.js";

export const PROXY_CONNECT_ERROR_CODES = new Set(["ECONNREFUSED", "ECONNRESET", "EHOSTUNREACH", "ENETUNREACH", "ENOTFOUND", "EAI_AGAIN", "EPIPE"]);

const MAX_RESPONSE_MB = 10;
export const MAX_RESPONSE_BYTES = MAX_RESPONSE_MB * 1024 * 1024;
const RESPONSE_TOO_LARGE_CODE = "ERR_ABORTED";
const NOT_JSON_MESSAGE = "Response is not JSON";

const limitResponseSize: HandlerFunction = (options, next) => {
	const controller = new AbortController();
	options.signal = controller.signal;
	const request = next(options);
	(request as RequestPromise).on("downloadProgress", ({ transferred }) => {
		if (transferred > MAX_RESPONSE_BYTES) controller.abort();
	});
	return request;
};

const isJsonContentType = (contentType: string): boolean => {
	const mediaType = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
	return mediaType.includes("application/json") || mediaType === "text/json" || mediaType.endsWith("+json");
};

export class HttpProvider implements IStatusProvider<HttpStatusPayload> {
	readonly type = "http";

	// Shared, pooled agents reused across every check
	private static readonly PROXY_AGENT_CACHE_MAX = 50;
	private readonly proxyAgents = new Map<string, { http: HttpProxyAgent; https: HttpsProxyAgent }>();
	private readonly httpAgent: HttpAgent;
	private readonly httpsAgent: HttpsAgent;
	private readonly httpsAgentInsecure: HttpsAgent;

	constructor(
		private got: Got,
		private advancedMatcher: IAdvancedMatcher
	) {
		this.got = got.extend({
			dnsCache: true,
			timeout: {
				request: 30000,
			},
			retry: { limit: 1 },
			handlers: [limitResponseSize],
		});

		const agentOptions = { keepAlive: true, maxSockets: 256, maxFreeSockets: 256 };
		this.httpAgent = new HttpAgent(agentOptions);
		this.httpsAgent = new HttpsAgent({ ...agentOptions, rejectUnauthorized: true });
		this.httpsAgentInsecure = new HttpsAgent({ ...agentOptions, rejectUnauthorized: false });
	}

	supports(type: MonitorType) {
		return type === "http";
	}

	private proxyFailureMessage = (error: RequestError, proxyUrl: string): string | undefined => {
		if (error.response || !error.code || !PROXY_CONNECT_ERROR_CODES.has(error.code)) {
			return undefined;
		}
		const { hostname, port } = new URL(proxyUrl);
		return `Proxy connection failed (${hostname}:${port}): ${error.message}`;
	};

	private getProxyAgents(proxyUrl: string, ignoreTlsErrors: boolean) {
		const key = `${proxyUrl}|${ignoreTlsErrors}`;
		const hit = this.proxyAgents.get(key);
		// Agent already exists, refresh
		if (hit) {
			this.proxyAgents.delete(key); // Refresh
			this.proxyAgents.set(key, hit);
			return hit;
		}

		// Create new agents
		const agentOptions = { keepAlive: true, maxSockets: 256, maxFreeSockets: 256, proxy: proxyUrl };
		const pair = {
			http: new HttpProxyAgent(agentOptions),
			https: new HttpsProxyAgent({ ...agentOptions, rejectUnauthorized: !ignoreTlsErrors }),
		};

		// Cache agents
		this.proxyAgents.set(key, pair);
		if (this.proxyAgents.size > HttpProvider.PROXY_AGENT_CACHE_MAX) {
			const [oldestKey] = this.proxyAgents.keys(); // Destructuring gets the first inserted, ie oldest, item
			if (oldestKey === undefined) return pair;
			const oldest = this.proxyAgents.get(oldestKey);
			oldest?.http.destroy();
			oldest?.https.destroy();
			this.proxyAgents.delete(oldestKey);
		}
		return pair;
	}

	private buildResponse<T>(
		monitor: Monitor,
		opts: {
			body: string;
			contentType: string;
			statusCode: number;
			statusUp: boolean;
			message: string;
			responseTime: number;
			timings?: MonitorStatusResponse<T>["timings"];
		}
	): MonitorStatusResponse<T> {
		const { body, contentType, statusCode, statusUp, message, responseTime, timings } = opts;

		// Return early for HEAD requests, no body to parse
		if (monitor.method === "HEAD") {
			return {
				monitorId: monitor.id,
				teamId: monitor.teamId,
				type: monitor.type,
				status: statusUp,
				code: statusCode,
				peerResponded: true,
				message,
				responseTime,
				timings,
				payload: body as T | string,
			};
		}

		const isJson = isJsonContentType(contentType);

		if (monitor.jsonPath && !isJson) {
			return {
				monitorId: monitor.id,
				teamId: monitor.teamId,
				type: monitor.type,
				status: false,
				code: statusCode,
				peerResponded: true,
				message: NOT_JSON_MESSAGE,
				responseTime,
				timings,
				payload: body,
			};
		}

		let payload: T | string;
		if (isJson) {
			try {
				payload = JSON.parse(body) as T;
			} catch {
				payload = body;
			}
		} else {
			payload = body;
		}

		const matchResult = this.advancedMatcher.validate<T | string>(monitor.jsonPath ? payload : body, monitor);

		return {
			monitorId: monitor.id,
			teamId: monitor.teamId,
			type: monitor.type,
			status: statusUp && matchResult.ok,
			code: statusCode,
			peerResponded: true,
			message: matchResult.ok ? message : matchResult.message,
			responseTime,
			timings,
			payload,
			extracted: matchResult.extracted,
		};
	}

	private contentFailureWithoutBody = (monitor: Monitor, contentType: string): string | undefined => {
		if (monitor.jsonPath && !isJsonContentType(contentType)) return NOT_JSON_MESSAGE;
		const checksContent = Boolean(monitor.useAdvancedMatching && (monitor.jsonPath || monitor.expectedValue));
		if (monitor.type === "http" && !checksContent) return undefined;
		return `Response is larger than ${MAX_RESPONSE_MB} MB, so its content was not checked`;
	};

	private buildTooLargeResponse<T>(monitor: Monitor, error: RequestError, statusCode: number, statusUp: boolean): MonitorStatusResponse<T> {
		const contentFailure = this.contentFailureWithoutBody(monitor, error.response?.headers["content-type"] ?? "");
		return {
			monitorId: monitor.id,
			teamId: monitor.teamId,
			type: monitor.type,
			status: statusUp && !contentFailure,
			code: statusCode,
			peerResponded: true,
			message: contentFailure ?? error.response?.statusMessage ?? "OK",
			responseTime: error.timings?.phases.total ?? 0,
			timings: error.timings,
			payload: null as T,
		};
	}

	private handleHttpError<T>(error: unknown, monitor: Monitor, ctx?: CheckContext): MonitorStatusResponse<T> {
		if (error instanceof HTTPError || error instanceof RequestError) {
			const statusCode = error.response?.statusCode;
			const statusUp = isStatusUp(statusCode, monitor.customUpCodes);
			const responseTime = error.timings?.phases?.total ?? 0;

			if (error instanceof RequestError && error.code === RESPONSE_TOO_LARGE_CODE && statusCode !== undefined) {
				return this.buildTooLargeResponse<T>(monitor, error, statusCode, statusUp);
			}

			if (!statusUp) {
				const message = (ctx?.proxyUrl && error instanceof RequestError && this.proxyFailureMessage(error, ctx.proxyUrl)) || error.message;

				return {
					monitorId: monitor.id,
					teamId: monitor.teamId,
					type: monitor.type,
					status: false,
					code: statusCode ?? NETWORK_ERROR,
					peerResponded: statusCode !== undefined || (!ctx?.proxyUrl && peerAnsweredFromError(error)),
					message: message,
					responseTime,
					timings: error.timings,
					payload: null as T,
				};
			}

			return this.buildResponse<T>(monitor, {
				body: (error.response?.body ?? "") as string,
				contentType: error.response?.headers?.["content-type"] || "",
				statusCode: statusCode ?? NETWORK_ERROR,
				statusUp,
				message: error.message,
				responseTime,
				timings: error.timings,
			});
		}

		return {
			monitorId: monitor.id,
			teamId: monitor.teamId,
			type: monitor.type,
			status: false,
			code: NETWORK_ERROR,
			peerResponded: !ctx?.proxyUrl && peerAnsweredFromError(error),
			message: error instanceof Error ? error.message : String(error),
			responseTime: 0,
			payload: null as T,
		};
	}

	private stripHeadersOnOriginChange = (url: string, headers: MonitorHeader[]): BeforeRedirectHook => {
		const startOrigin = new URL(url).origin;
		return (options) => {
			if (!(options.url instanceof URL) || options.url.origin === startOrigin) return;
			for (const { key } of headers) {
				delete options.headers[key.toLowerCase()];
			}
		};
	};

	private cookieHooks = (url: string, configuredCookie: string | undefined): { beforeRedirect: BeforeRedirectHook; beforeRetry: BeforeRetryHook } => {
		const jar = new CookieJar();
		const startOrigin = new URL(url).origin;
		let leftStartOrigin = false;

		const updateCookies = async (options: Pick<Options, "url" | "headers">, response: PlainResponse | undefined) => {
			for (const cookie of response?.headers["set-cookie"] ?? []) {
				await jar.setCookie(cookie, response?.url ?? url, { ignoreError: true });
			}
			if (!(options.url instanceof URL)) return;
			if (options.url.origin !== startOrigin) leftStartOrigin = true;
			const cookies = [await jar.getCookieString(options.url.href)];
			if (configuredCookie && !leftStartOrigin) cookies.unshift(configuredCookie);
			const header = cookies.filter(Boolean).join("; ");
			if (!header) {
				delete options.headers.cookie;
				return;
			}
			options.headers.cookie = header;
		};

		return {
			beforeRedirect: updateCookies,
			beforeRetry: (error) => updateCookies(error.options, error.response),
		};
	};

	async handle<T>(monitor: Monitor, ctx?: CheckContext): Promise<MonitorStatusResponse<T>> {
		const { url, ignoreTlsErrors } = monitor;

		if (!url) {
			throw new Error("URL is required for HTTP monitor");
		}

		const secret = ctx?.secret;
		const configured = (ctx?.headers ?? []).filter(({ key }) => !secret || key.toLowerCase() !== "authorization");
		const headers = Object.fromEntries(configured.map(({ key, value }) => [key, value]));
		if (secret) headers.Authorization = `Bearer ${secret}`;

		const options: Record<string, unknown> = {
			headers: Object.keys(headers).length > 0 ? headers : undefined,
		};

		options.agent = ctx?.proxyUrl
			? this.getProxyAgents(ctx.proxyUrl, Boolean(ignoreTlsErrors))
			: {
					http: this.httpAgent,
					https: ignoreTlsErrors ? this.httpsAgentInsecure : this.httpsAgent,
				};

		options.method = monitor.method;

		const configuredCookie = configured.find(({ key }) => key.toLowerCase() === "cookie")?.value;

		try {
			const cookies = this.cookieHooks(url, configuredCookie);
			const beforeRedirect = [cookies.beforeRedirect];
			if (ctx?.headers?.length) beforeRedirect.unshift(this.stripHeadersOnOriginChange(url, ctx.headers));
			options.hooks = { beforeRedirect, beforeRetry: [cookies.beforeRetry] };
			const response = await this.got<string>(url, options);
			const statusUp = isStatusUp(response.statusCode, monitor.customUpCodes);

			return this.buildResponse<T>(monitor, {
				body: response.body,
				contentType: response.headers["content-type"] || "",
				statusCode: response.statusCode,
				statusUp,
				message: response.statusMessage ?? "OK",
				responseTime: response.timings?.phases.total ?? 0,
				timings: response.timings,
			});
		} catch (error: unknown) {
			return this.handleHttpError(error, monitor, ctx);
		}
	}
}
