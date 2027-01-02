import { IStatusProvider } from "@/service/networkProviders/IStatusProvider.js";
import { GrpcStatusPayload, MonitorStatusResponse } from "@/types/network.js";
import { Monitor, MonitorType } from "@/domain/monitors/monitor.type.js";
import { AppError, internalError } from "@/utils/AppError.js";
import { timeRequest } from "@/service/networkProviders/utils.js";
import * as grpc from "@grpc/grpc-js";
import * as protoLoader from "@grpc/proto-loader";

import path from "path";
import { fileURLToPath } from "url";

type GrpcType = typeof grpc;
type ProtoLoaderType = typeof protoLoader;

const SERVICE_NAME = "GrpcProvider";
const GRPC_TLS_URL = /^https:\/\//;

export class GrpcProvider implements IStatusProvider<GrpcStatusPayload> {
	readonly type = "grpc";
	constructor(
		private grpc: GrpcType,
		private protoLoader: ProtoLoaderType
	) {}

	supports(type: MonitorType): boolean {
		return type === "grpc";
	}

	// gRPC codes that mean the call never reached a server. Everything else in 0-16 is the server's own answer,
	// including NOT_SERVING, which shares NETWORK_ERROR with a connection failure and so cannot be read from `code`.
	// A call that fails with no gRPC code at all never got as far as the protocol.
	private peerAnswered(code: number | undefined): boolean {
		const UNREACHABLE_GRPC_CODES: ReadonlySet<number> = new Set([
			4, // DEADLINE_EXCEEDED
			14, // UNAVAILABLE
		]);
		return typeof code === "number" && !UNREACHABLE_GRPC_CODES.has(code);
	}

	private getGrpcStatusName(code: number): string {
		const statusNames: Record<number, string> = {
			0: "OK",
			1: "CANCELLED",
			2: "UNKNOWN",
			3: "INVALID_ARGUMENT",
			4: "DEADLINE_EXCEEDED",
			5: "NOT_FOUND",
			6: "ALREADY_EXISTS",
			7: "PERMISSION_DENIED",
			8: "RESOURCE_EXHAUSTED",
			9: "FAILED_PRECONDITION",
			10: "ABORTED",
			11: "OUT_OF_RANGE",
			12: "UNIMPLEMENTED",
			13: "INTERNAL",
			14: "UNAVAILABLE",
			15: "DATA_LOSS",
			16: "UNAUTHENTICATED",
		};
		return statusNames[code] || "UNKNOWN";
	}

	private getCredentials(url: string, ignoreTlsErrors: boolean) {
		if (!GRPC_TLS_URL.test(url)) return this.grpc.credentials.createInsecure();
		if (ignoreTlsErrors) return this.grpc.credentials.createSsl(null, null, null, { rejectUnauthorized: false });
		return this.grpc.credentials.createSsl();
	}

	async handle(monitor: Monitor): Promise<MonitorStatusResponse<GrpcStatusPayload>> {
		try {
			const { id, teamId, type, url, port, ignoreTlsErrors } = monitor;
			const grpcServiceName = monitor.grpcServiceName || "";

			if (!url) {
				throw new AppError(internalError, { message: "Monitor host is required", service: SERVICE_NAME });
			}
			if (!port) {
				throw new AppError(internalError, { message: "Monitor port is required", service: SERVICE_NAME });
			}

			const host = url.replace(/^https?:\/\//, "").split(/[/?#:]/)[0];
			const target = `${host}:${port}`;

			const currentFilePath = fileURLToPath(import.meta.url);
			const protoPath = path.join(path.dirname(currentFilePath), "..", "protos", "health.proto");
			const packageDefinition = this.protoLoader.loadSync(protoPath, {
				keepCase: true,
				longs: String,
				enums: String,
				defaults: true,
				oneofs: true,
			});
			const grpcObject = this.grpc.loadPackageDefinition(packageDefinition) as unknown as {
				grpc: {
					health: {
						v1: {
							Health: new (
								target: string,
								credentials: unknown
							) => {
								Check: (request: { service: string }, options: { deadline: Date }, callback: (err: unknown, response: unknown) => void) => void;
								close: () => void;
							};
						};
					};
				};
			};
			const healthService = grpcObject.grpc.health.v1.Health;

			const credentials = this.getCredentials(url, ignoreTlsErrors);
			const client = new healthService(target, credentials);

			const TIMEOUT_MS = 10000;
			const deadline = new Date(Date.now() + TIMEOUT_MS);

			const { response, responseTime, error } = await timeRequest<GrpcStatusPayload>(() => {
				return new Promise<GrpcStatusPayload>((resolve, reject) => {
					client.Check({ service: grpcServiceName }, { deadline }, (err: unknown, response: unknown) => {
						client.close();

						if (err) {
							const grpcErr = err as { code?: number; details?: string; message?: string };
							const payload: GrpcStatusPayload = {
								grpcStatusCode: grpcErr.code ?? -1,
								grpcStatusName: this.getGrpcStatusName(grpcErr.code ?? -1),
								serviceName: grpcServiceName,
								servingStatus: "UNKNOWN",
							};
							const grpcError = new AppError(internalError, {
								message: grpcErr.details || grpcErr.message || "gRPC error",
								service: SERVICE_NAME,
							}) as AppError & { grpcPayload?: GrpcStatusPayload; grpcCode?: number };
							grpcError.grpcPayload = payload;
							grpcError.grpcCode = grpcErr.code;
							reject(grpcError);
							return;
						}

						const resp = response as { status?: string } | undefined;
						const servingStatus = resp?.status ?? "UNKNOWN";
						resolve({
							grpcStatusCode: 0,
							grpcStatusName: "OK",
							serviceName: grpcServiceName,
							servingStatus,
						});
					});
				});
			});

			if (error) {
				const grpcError = error as AppError & { grpcPayload?: GrpcStatusPayload; grpcCode?: number };
				const payload = grpcError.grpcPayload;
				return {
					monitorId: id,
					teamId: teamId,
					type: type,
					status: false,
					code: grpcError.grpcCode ?? 5000,
					peerResponded: this.peerAnswered(grpcError.grpcCode),
					message: grpcError.message ?? "gRPC health check failed",
					responseTime,
					payload: payload ?? null,
				};
			}

			const grpcPayload = response as GrpcStatusPayload;
			const isServing = grpcPayload.servingStatus === "SERVING";

			return {
				monitorId: id,
				teamId: teamId,
				type: type,
				status: isServing,
				code: isServing ? 200 : 5000,
				// The server replied, whatever it said, so this failure is never the instance's own egress.
				peerResponded: true,
				message: isServing ? `gRPC service healthy (${grpcPayload.servingStatus})` : `gRPC service unhealthy (${grpcPayload.servingStatus})`,
				responseTime,
				payload: grpcPayload,
			};
		} catch (err: unknown) {
			const originalMessage = err instanceof Error ? err.message : String(err);
			throw new AppError(internalError, {
				message: originalMessage || "Error performing gRPC health check",
				service: SERVICE_NAME,
				details: { url: monitor.url, port: monitor.port, grpcServiceName: monitor.grpcServiceName },
			});
		}
	}
}
