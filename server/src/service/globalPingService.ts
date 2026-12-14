import type { GeoContinent, GeoCheckResult, GeoCheckTimings, GeoCheckLocation } from "@/domain/geo-checks/geo-check.type.js";
import { supportsGeoCheck, type HttpStatusCode } from "@/domain/monitors/monitor.type.js";
import { MonitorType } from "@/domain/monitors/monitor.type.js";
import type { ILogger } from "@/utils/logger/logger.js";
import got from "got";
import { isStatusUp } from "@/service/networkProviders/utils.js";
import { NETWORK_ERROR } from "@/types/network.js";

const SERVICE_NAME = "GlobalPingService";
const GLOBAL_PING_API_BASE = "https://api.globalping.io/v1";
const POLL_INTERVAL_MS = 2000;
const MAX_POLL_TIMEOUT_MS = 30000;

interface GlobalPingMeasurementRequest {
	type: MonitorType;
	target: string;
	locations: Array<{ continent: GeoContinent }>;
	limit: number;
}

interface GlobalPingMeasurementResponse {
	id: string;
	type: string;
	status: "in-progress" | "finished" | "failed";
	probesCount: number;
	results?: GlobalPingProbeResult[];
}

interface GlobalPingProbeResult {
	probe: {
		continent: GeoContinent;
		region: string;
		country: string;
		state: string | null;
		city: string;
		longitude: number;
		latitude: number;
	};
	result: {
		status: "in-progress" | "finished" | "failed" | "offline";
		failureSource?: "target" | "resolver" | "internal";
		statusCode?: number;
		statusCodeName?: string;
		timings?: {
			total: number;
			dns: number;
			tcp: number;
			tls: number;
			firstByte: number;
			download: number;
		};
		stats?: {
			min: number;
			max: number;
			avg: number;
			total: number;
			loss: number;
			rcv: number;
			drop: number;
		};
		rawOutput?: string;
	};
}

export interface IGlobalPingService {
	createMeasurement(monitorType: MonitorType, url: string, locations: GeoContinent[]): Promise<string | null>;
	pollForResults(measurementId: string, timeoutMs?: number, customUpCodes?: HttpStatusCode[]): Promise<GeoCheckResult[]>;
}

export class GlobalPingService implements IGlobalPingService {
	static SERVICE_NAME = SERVICE_NAME;

	private logger: ILogger;

	constructor(logger: ILogger) {
		this.logger = logger.child({ service: SERVICE_NAME });
	}

	async createMeasurement(monitorType: MonitorType, url: string, locations: GeoContinent[]): Promise<string | null> {
		try {
			if (!supportsGeoCheck(monitorType)) {
				throw new Error(`Unsupported monitor type for GlobalPing: ${monitorType}`);
			}
			// GlobalPing API expects target without protocol (http:// or https://)
			const cleanTarget = url.replace(/^https?:\/\//, "");

			const requestBody: GlobalPingMeasurementRequest = {
				type: monitorType,
				target: cleanTarget,
				locations: locations.map((continent) => ({ continent })),
				limit: locations.length,
			};

			const response = await got.post<GlobalPingMeasurementResponse>(`${GLOBAL_PING_API_BASE}/measurements`, {
				json: requestBody,
				responseType: "json",
				timeout: { request: 10000 },
			});

			const measurementId = response.body.id;

			this.logger.debug({ measurementId, target: cleanTarget }, "Created GlobalPing measurement");

			return measurementId;
		} catch (error: unknown) {
			this.logger.error({ err: error }, "GlobalPing API unavailable, skipping geo check");
			return null;
		}
	}

	async pollForResults(
		measurementId: string,
		timeoutMs: number = MAX_POLL_TIMEOUT_MS,
		customUpCodes: HttpStatusCode[] = []
	): Promise<GeoCheckResult[]> {
		const startTime = Date.now();

		while (Date.now() - startTime < timeoutMs) {
			try {
				const response = await got.get<GlobalPingMeasurementResponse>(`${GLOBAL_PING_API_BASE}/measurements/${measurementId}`, {
					responseType: "json",
					timeout: { request: 5000 },
				});

				const measurement = response.body;

				if (measurement.status === "finished") {
					const results = this.transformResults(measurement.results || [], customUpCodes);
					this.logger.debug({ measurementId, resultsCount: results.length }, "GlobalPing measurement completed");
					return results;
				}

				if (measurement.status === "failed") {
					this.logger.warn({ measurementId }, "GlobalPing measurement failed");
					return [];
				}

				// Still in-progress, wait and poll again
				await this.sleep(POLL_INTERVAL_MS);
			} catch (error: unknown) {
				this.logger.error({ err: error, measurementId }, "Error polling GlobalPing API");
				return [];
			}
		}

		// Timeout reached
		this.logger.warn({ measurementId, timeoutMs }, "GlobalPing measurement polling timeout");
		return [];
	}

	private transformResults(probeResults: GlobalPingProbeResult[], customUpCodes: HttpStatusCode[] = []): GeoCheckResult[] {
		const successfulResults: GeoCheckResult[] = [];

		for (const probeResult of probeResults) {
			const { status, failureSource } = probeResult.result;
			const isTargetFailure = status === "failed" && (failureSource === undefined || failureSource === "target");

			if (status !== "finished" && !isTargetFailure) {
				continue;
			}

			const location: GeoCheckLocation = {
				continent: probeResult.probe.continent,
				region: probeResult.probe.region,
				country: probeResult.probe.country,
				state: probeResult.probe.state || "",
				city: probeResult.probe.city,
				longitude: probeResult.probe.longitude,
				latitude: probeResult.probe.latitude,
			};

			if (isTargetFailure) {
				successfulResults.push({
					location,
					status: false,
					statusCode: NETWORK_ERROR,
					timings: { total: 0, dns: 0, tcp: 0, tls: 0, firstByte: 0, download: 0 },
				});
				continue;
			}

			// HTTP results have statusCode and timings, ping results have stats
			if (probeResult.result.statusCode && probeResult.result.timings) {
				const timings: GeoCheckTimings = {
					total: probeResult.result.timings.total,
					dns: probeResult.result.timings.dns,
					tcp: probeResult.result.timings.tcp,
					tls: probeResult.result.timings.tls,
					firstByte: probeResult.result.timings.firstByte,
					download: probeResult.result.timings.download,
				};

				successfulResults.push({
					location,
					status: isStatusUp(probeResult.result.statusCode, customUpCodes),
					statusCode: probeResult.result.statusCode,
					timings,
				});
			} else if (probeResult.result.stats) {
				successfulResults.push({
					location,
					status: probeResult.result.stats.loss === 0,
					statusCode: probeResult.result.stats.loss === 0 ? 200 : NETWORK_ERROR,
					timings: {
						total: probeResult.result.stats.avg,
						dns: 0,
						tcp: 0,
						tls: 0,
						firstByte: 0,
						download: 0,
					},
				});
			}
		}

		return successfulResults;
	}

	private sleep(ms: number): Promise<void> {
		return new Promise((resolve) => setTimeout(resolve, ms));
	}
}
