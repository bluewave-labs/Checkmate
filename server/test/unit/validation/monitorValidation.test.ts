import { describe, expect, it } from "@jest/globals";
import { readFileSync } from "node:fs";
import {
	createMonitorBodyValidation,
	editMonitorBodyValidation,
	importMonitorsBodyValidation,
	getDockerContainerLogsQueryValidation,
	getMonitorsByTeamIdQueryValidation,
	getMonitorsWithChecksQueryValidation,
} from "../../../src/api/validation/monitorValidation.ts";
import {
	ForbiddenMonitorHeaderNames,
	MONITOR_HEADER_NAME_MAX_LENGTH,
	MONITOR_HEADER_VALUE_MAX_LENGTH,
	MONITOR_HEADERS_MAX,
} from "../../../src/domain/monitors/monitor.type.ts";

describe("getDockerContainerLogsQueryValidation", () => {
	it("defaults limit to 20", () => {
		expect(getDockerContainerLogsQueryValidation.parse({})).toEqual({ limit: 20 });
	});

	it("rejects a limit above 50", () => {
		expect(() => getDockerContainerLogsQueryValidation.parse({ limit: 51 })).toThrow();
	});

	it("rejects a non-ISO before cursor", () => {
		expect(() => getDockerContainerLogsQueryValidation.parse({ before: "yesterday" })).toThrow();
	});

	it("rejects a non-ISO after cursor", () => {
		expect(() => getDockerContainerLogsQueryValidation.parse({ after: "yesterday" })).toThrow();
	});

	it("rejects before and after together", () => {
		expect(() => getDockerContainerLogsQueryValidation.parse({ before: "2026-01-02T00:00:00.000Z", after: "2026-01-01T00:00:00.000Z" })).toThrow();
	});
});

const baseDnsBody = {
	name: "DNS check",
	type: "dns" as const,
	url: "example.com",
};

describe("monitorValidation — DNS fields", () => {
	describe("createMonitorBodyValidation", () => {
		it("retains dnsServer and dnsRecordType on a DNS monitor", () => {
			const parsed = createMonitorBodyValidation.parse({
				...baseDnsBody,
				dnsServer: "8.8.8.8",
				dnsRecordType: "A",
			});

			expect(parsed.dnsServer).toBe("8.8.8.8");
			expect(parsed.dnsRecordType).toBe("A");
		});

		it("accepts every supported DNS record type", () => {
			for (const recordType of ["A", "AAAA", "CNAME", "MX", "TXT", "NS"] as const) {
				const parsed = createMonitorBodyValidation.parse({
					...baseDnsBody,
					dnsServer: "1.1.1.1",
					dnsRecordType: recordType,
				});
				expect(parsed.dnsRecordType).toBe(recordType);
			}
		});

		it("rejects unknown DNS record types", () => {
			expect(() =>
				createMonitorBodyValidation.parse({
					...baseDnsBody,
					dnsServer: "8.8.8.8",
					dnsRecordType: "BOGUS",
				})
			).toThrow();
		});

		it("treats DNS fields as optional (other monitor types still validate)", () => {
			const parsed = createMonitorBodyValidation.parse({
				name: "HTTP check",
				type: "http",
				url: "https://example.com",
			});

			expect(parsed.dnsServer).toBeUndefined();
			expect(parsed.dnsRecordType).toBeUndefined();
		});

		it("rejects a DNS monitor whose url has a scheme or path", () => {
			for (const badUrl of ["https://example.com", "example.com/path", "example.com:53", " example.com"]) {
				expect(() =>
					createMonitorBodyValidation.parse({
						...baseDnsBody,
						url: badUrl,
						dnsServer: "8.8.8.8",
						dnsRecordType: "A",
					})
				).toThrow();
			}
		});

		it("rejects a DNS monitor with an invalid dnsServer", () => {
			expect(() =>
				createMonitorBodyValidation.parse({
					...baseDnsBody,
					dnsServer: "not-an-ip",
					dnsRecordType: "A",
				})
			).toThrow();
		});

		it("accepts service labels with leading underscore (DMARC, SRV, ACME)", () => {
			for (const url of ["_dmarc.example.com", "_imaps._tcp.example.com", "_acme-challenge.example.com"]) {
				const parsed = createMonitorBodyValidation.parse({
					...baseDnsBody,
					url,
					dnsServer: "8.8.8.8",
					dnsRecordType: "TXT",
				});
				expect(parsed.url).toBe(url);
			}
		});

		it("does not enforce the hostname rule for non-DNS monitors", () => {
			const parsed = createMonitorBodyValidation.parse({
				name: "HTTP check",
				type: "http",
				url: "https://example.com/some/path",
			});

			expect(parsed.url).toBe("https://example.com/some/path");
		});
	});

	describe("editMonitorBodyValidation", () => {
		it("retains dnsServer and dnsRecordType on edits", () => {
			const parsed = editMonitorBodyValidation.parse({
				dnsServer: "1.1.1.1",
				dnsRecordType: "MX",
			});

			expect(parsed.dnsServer).toBe("1.1.1.1");
			expect(parsed.dnsRecordType).toBe("MX");
		});
	});

	describe("importMonitorsBodyValidation", () => {
		it("retains dnsServer and dnsRecordType on imported DNS monitors", () => {
			const parsed = importMonitorsBodyValidation.parse({
				monitors: [
					{
						name: "Imported DNS",
						type: "dns",
						url: "example.com",
						dnsServer: "8.8.4.4",
						dnsRecordType: "TXT",
					},
				],
			});

			expect(parsed.monitors[0].dnsServer).toBe("8.8.4.4");
			expect(parsed.monitors[0].dnsRecordType).toBe("TXT");
		});
	});
});

describe("monitorValidation — strategy gating", () => {
	describe("createMonitorBodyValidation", () => {
		it("accepts strategy on pagespeed monitors", () => {
			const parsed = createMonitorBodyValidation.parse({
				name: "PS check",
				type: "pagespeed",
				url: "https://example.com",
				strategy: "mobile",
			});
			expect(parsed.strategy).toBe("mobile");
		});

		it("accepts pagespeed monitors without a strategy", () => {
			const parsed = createMonitorBodyValidation.parse({
				name: "PS check",
				type: "pagespeed",
				url: "https://example.com",
			});
			expect(parsed.strategy).toBeUndefined();
		});

		it("rejects strategy on non-pagespeed monitor types", () => {
			for (const type of ["http", "ping", "docker", "port", "game", "grpc", "websocket", "dns", "hardware"] as const) {
				expect(() =>
					createMonitorBodyValidation.parse({
						name: "wrong-type check",
						type,
						url: type === "dns" ? "example.com" : "https://example.com",
						strategy: "desktop",
					})
				).toThrow();
			}
		});

		it("allows non-pagespeed monitors without a strategy", () => {
			const parsed = createMonitorBodyValidation.parse({
				name: "HTTP check",
				type: "http",
				url: "https://example.com",
			});
			expect(parsed.strategy).toBeUndefined();
		});
	});

	describe("editMonitorBodyValidation", () => {
		it("rejects strategy when type is explicitly non-pagespeed", () => {
			expect(() =>
				editMonitorBodyValidation.parse({
					type: "http",
					strategy: "mobile",
				})
			).toThrow();
		});

		it("allows strategy when type is omitted (partial edit)", () => {
			const parsed = editMonitorBodyValidation.parse({
				strategy: "mobile",
			});
			expect(parsed.strategy).toBe("mobile");
		});
	});

	describe("importMonitorsBodyValidation", () => {
		it("does not inject a default strategy on imported HTTP monitors", () => {
			const parsed = importMonitorsBodyValidation.parse({
				monitors: [
					{
						name: "Imported HTTP",
						type: "http",
						url: "https://example.com",
					},
				],
			});
			expect(parsed.monitors[0].strategy).toBeUndefined();
		});

		it("defaults dockerLogsEnabled to false on imported docker monitors", () => {
			const parsed = importMonitorsBodyValidation.parse({
				monitors: [
					{
						name: "Imported Docker",
						type: "docker",
						url: "unix:///var/run/docker.sock",
					},
				],
			});
			expect(parsed.monitors[0].dockerLogsEnabled).toBe(false);
		});

		it("defaults the docker alert switches to false on imported docker monitors", () => {
			const parsed = importMonitorsBodyValidation.parse({
				monitors: [
					{
						name: "Imported Docker",
						type: "docker",
						url: "unix:///var/run/docker.sock",
					},
				],
			});
			expect(parsed.monitors[0].dockerAlertOnStopped).toBe(false);
			expect(parsed.monitors[0].dockerAlertOnUnhealthy).toBe(false);
		});

		it("rejects strategy on imported non-pagespeed monitors", () => {
			expect(() =>
				importMonitorsBodyValidation.parse({
					monitors: [
						{
							name: "Imported HTTP",
							type: "http",
							url: "https://example.com",
							strategy: "desktop",
						},
					],
				})
			).toThrow();
		});
	});
});

describe("monitorValidation — HEAD method gating", () => {
	const baseHead = {
		name: "HEAD check",
		type: "http" as const,
		url: "https://example.com",
		method: "HEAD" as const,
	};

	describe("createMonitorBodyValidation", () => {
		it("accepts a HEAD monitor with no body matching", () => {
			const parsed = createMonitorBodyValidation.parse(baseHead);
			expect(parsed.method).toBe("HEAD");
		});

		it("accepts GET together with advanced matching", () => {
			const parsed = createMonitorBodyValidation.parse({
				...baseHead,
				method: "GET",
				useAdvancedMatching: true,
				jsonPath: "status",
			});
			expect(parsed.method).toBe("GET");
		});

		it("rejects HEAD combined with advanced matching", () => {
			expect(() => createMonitorBodyValidation.parse({ ...baseHead, useAdvancedMatching: true })).toThrow();
		});

		it("rejects HEAD combined with a non-empty jsonPath", () => {
			expect(() => createMonitorBodyValidation.parse({ ...baseHead, jsonPath: "status" })).toThrow();
		});

		it("allows HEAD with an empty-string jsonPath", () => {
			const parsed = createMonitorBodyValidation.parse({ ...baseHead, jsonPath: "" });
			expect(parsed.method).toBe("HEAD");
		});
	});

	describe("editMonitorBodyValidation", () => {
		it("rejects HEAD combined with advanced matching", () => {
			expect(() => editMonitorBodyValidation.parse({ method: "HEAD", useAdvancedMatching: true })).toThrow();
		});
	});

	describe("importMonitorsBodyValidation", () => {
		it("rejects HEAD combined with a jsonPath on imported monitors", () => {
			expect(() => importMonitorsBodyValidation.parse({ monitors: [{ ...baseHead, jsonPath: "status" }] })).toThrow();
		});
	});
});

describe("monitorValidation — regex pattern gating", () => {
	const baseRegex = {
		name: "regex check",
		type: "http" as const,
		url: "https://example.com",
		useAdvancedMatching: true,
		matchMethod: "regex" as const,
	};

	describe("createMonitorBodyValidation", () => {
		it("accepts an RE2-supported regex pattern", () => {
			const parsed = createMonitorBodyValidation.parse({ ...baseRegex, expectedValue: "^2\\d{2}$" });
			expect(parsed.expectedValue).toBe("^2\\d{2}$");
		});

		it("rejects a pattern using a backreference", () => {
			expect(() => createMonitorBodyValidation.parse({ ...baseRegex, expectedValue: "(a+)\\1" })).toThrow();
		});

		it("rejects a pattern using lookahead", () => {
			expect(() => createMonitorBodyValidation.parse({ ...baseRegex, expectedValue: "foo(?=bar)" })).toThrow();
		});

		it("ignores an invalid regex when matchMethod is not 'regex'", () => {
			const parsed = createMonitorBodyValidation.parse({ ...baseRegex, matchMethod: "include", expectedValue: "(a+)\\1" });
			expect(parsed.expectedValue).toBe("(a+)\\1");
		});

		it("ignores an empty expectedValue", () => {
			const parsed = createMonitorBodyValidation.parse({ ...baseRegex, expectedValue: "" });
			expect(parsed.matchMethod).toBe("regex");
		});
	});

	describe("editMonitorBodyValidation", () => {
		it("rejects a pattern using a backreference", () => {
			expect(() => editMonitorBodyValidation.parse({ matchMethod: "regex", expectedValue: "(a+)\\1" })).toThrow();
		});
	});

	describe("importMonitorsBodyValidation", () => {
		it("rejects a pattern using a backreference on imported monitors", () => {
			expect(() => importMonitorsBodyValidation.parse({ monitors: [{ ...baseRegex, expectedValue: "(a+)\\1" }] })).toThrow();
		});
	});
});

describe("monitorValidation — customUpCodes", () => {
	const baseHttpBody = {
		name: "HTTP check",
		type: "http" as const,
		url: "https://example.com",
	};

	describe("createMonitorBodyValidation", () => {
		it("accepts valid HTTP status codes", () => {
			const parsed = createMonitorBodyValidation.parse({
				...baseHttpBody,
				customUpCodes: [200, 301, 404, 503],
			});
			expect(parsed.customUpCodes).toEqual([200, 301, 404, 503]);
		});

		it("accepts non-standard HTTP status codes (Cloudflare, AWS ELB, etc.)", () => {
			const parsed = createMonitorBodyValidation.parse({
				...baseHttpBody,
				customUpCodes: [419, 420, 440, 449, 460, 463, 497, 499, 509, 520, 521, 522, 523, 524, 525, 526, 527, 529, 530, 561],
			});
			expect(parsed.customUpCodes).toEqual([419, 420, 440, 449, 460, 463, 497, 499, 509, 520, 521, 522, 523, 524, 525, 526, 527, 529, 530, 561]);
		});

		it("rejects invalid HTTP status codes", () => {
			expect(() =>
				createMonitorBodyValidation.parse({
					...baseHttpBody,
					customUpCodes: [5000],
				})
			).toThrow();

			expect(() =>
				createMonitorBodyValidation.parse({
					...baseHttpBody,
					customUpCodes: [-1],
				})
			).toThrow();
		});

		it("rejects fractional or floating-point status codes", () => {
			expect(() =>
				createMonitorBodyValidation.parse({
					...baseHttpBody,
					customUpCodes: [200.5],
				})
			).toThrow();
		});

		it("rejects status codes below 100", () => {
			expect(() =>
				createMonitorBodyValidation.parse({
					...baseHttpBody,
					customUpCodes: [99],
				})
			).toThrow();
		});

		it("rejects valid-looking but mathematically unsupported status codes (e.g. 599)", () => {
			expect(() =>
				createMonitorBodyValidation.parse({
					...baseHttpBody,
					customUpCodes: [599], // Not in Node's default list nor our expanded list
				})
			).toThrow();
		});

		it("defaults to an empty array when not provided", () => {
			const parsed = createMonitorBodyValidation.parse(baseHttpBody);
			expect(parsed.customUpCodes).toEqual([]);
		});
	});

	describe("editMonitorBodyValidation", () => {
		it("accepts valid HTTP status codes on edits", () => {
			const parsed = editMonitorBodyValidation.parse({
				customUpCodes: [200, 201],
			});
			expect(parsed.customUpCodes).toEqual([200, 201]);
		});

		it("accepts non-standard HTTP status codes on edits", () => {
			const parsed = editMonitorBodyValidation.parse({
				customUpCodes: [419, 420, 440, 449, 460, 463, 497, 499, 509, 520, 521, 522, 523, 524, 525, 526, 527, 529, 530, 561],
			});
			expect(parsed.customUpCodes).toEqual([419, 420, 440, 449, 460, 463, 497, 499, 509, 520, 521, 522, 523, 524, 525, 526, 527, 529, 530, 561]);
		});

		it("rejects invalid HTTP status codes on edits", () => {
			expect(() =>
				editMonitorBodyValidation.parse({
					customUpCodes: [9999],
				})
			).toThrow();
		});
	});

	describe("importMonitorsBodyValidation", () => {
		it("retains valid HTTP status codes on imported HTTP monitors", () => {
			const parsed = importMonitorsBodyValidation.parse({
				monitors: [
					{
						...baseHttpBody,
						customUpCodes: [404],
					},
				],
			});
			expect(parsed.monitors[0].customUpCodes).toEqual([404]);
		});

		it("accepts non-standard HTTP status codes on imported HTTP monitors", () => {
			const parsed = importMonitorsBodyValidation.parse({
				monitors: [
					{
						...baseHttpBody,
						customUpCodes: [419, 420, 440, 449, 460, 463, 497, 499, 509, 520, 521, 522, 523, 524, 525, 526, 527, 529, 530, 561],
					},
				],
			});
			expect(parsed.monitors[0].customUpCodes).toEqual([
				419, 420, 440, 449, 460, 463, 497, 499, 509, 520, 521, 522, 523, 524, 525, 526, 527, 529, 530, 561,
			]);
		});

		it("rejects invalid HTTP status codes on imported HTTP monitors", () => {
			expect(() =>
				importMonitorsBodyValidation.parse({
					monitors: [
						{
							...baseHttpBody,
							customUpCodes: [5000],
						},
					],
				})
			).toThrow();
		});

		it("defaults to an empty array when not provided on import", () => {
			const parsed = importMonitorsBodyValidation.parse({
				monitors: [baseHttpBody],
			});
			expect(parsed.monitors[0].customUpCodes).toEqual([]);
		});
	});
});

describe("monitorValidation — proxy fields", () => {
	const baseHttpBody = {
		name: "HTTP check",
		type: "http" as const,
		url: "https://example.com",
	};
	const PROXY_ID = "64b7a1f2c9e77a001a2b3c4d";

	describe("createMonitorBodyValidation", () => {
		it("defaults proxyMode to inherit", () => {
			const parsed = createMonitorBodyValidation.parse(baseHttpBody);

			expect(parsed.proxyMode).toBe("inherit");
			expect(parsed.proxyId).toBeUndefined();
		});

		it("accepts custom mode with a proxyId", () => {
			const parsed = createMonitorBodyValidation.parse({ ...baseHttpBody, proxyMode: "custom", proxyId: PROXY_ID });

			expect(parsed.proxyMode).toBe("custom");
			expect(parsed.proxyId).toBe(PROXY_ID);
		});

		it("rejects custom mode without a proxyId", () => {
			expect(() => createMonitorBodyValidation.parse({ ...baseHttpBody, proxyMode: "custom" })).toThrow();
		});

		it("rejects custom mode with an empty-string proxyId", () => {
			expect(() => createMonitorBodyValidation.parse({ ...baseHttpBody, proxyMode: "custom", proxyId: "" })).toThrow();
		});

		it("normalizes an empty-string proxyId to undefined on non-custom modes", () => {
			for (const proxyMode of ["inherit", "none"] as const) {
				const parsed = createMonitorBodyValidation.parse({ ...baseHttpBody, proxyMode, proxyId: "" });
				expect(parsed.proxyId).toBeUndefined();
			}
		});

		it("rejects a proxyId that is not a valid ObjectId", () => {
			expect(() => createMonitorBodyValidation.parse({ ...baseHttpBody, proxyMode: "custom", proxyId: "proxy-1" })).toThrow();
		});

		it("rejects an unknown proxyMode", () => {
			expect(() => createMonitorBodyValidation.parse({ ...baseHttpBody, proxyMode: "global" })).toThrow();
		});

		it("allows a stray proxyId on non-custom modes", () => {
			for (const proxyMode of ["inherit", "none"] as const) {
				const parsed = createMonitorBodyValidation.parse({ ...baseHttpBody, proxyMode, proxyId: PROXY_ID });
				expect(parsed.proxyMode).toBe(proxyMode);
			}
		});
	});

	describe("editMonitorBodyValidation", () => {
		it("leaves proxyMode unset when omitted (no default injected on PATCH)", () => {
			const parsed = editMonitorBodyValidation.parse({ name: "Renamed" });

			expect(parsed.proxyMode).toBeUndefined();
		});

		it("rejects custom mode without a proxyId", () => {
			expect(() => editMonitorBodyValidation.parse({ proxyMode: "custom" })).toThrow();
		});

		it("accepts custom mode with a proxyId", () => {
			const parsed = editMonitorBodyValidation.parse({ proxyMode: "custom", proxyId: PROXY_ID });

			expect(parsed.proxyId).toBe(PROXY_ID);
		});

		it("normalizes an empty-string proxyId to undefined", () => {
			const parsed = editMonitorBodyValidation.parse({ proxyMode: "inherit", proxyId: "" });

			expect(parsed.proxyId).toBeUndefined();
		});

		it("rejects a proxyId that is not a valid ObjectId", () => {
			expect(() => editMonitorBodyValidation.parse({ proxyMode: "custom", proxyId: "not-an-object-id" })).toThrow();
		});
	});

	describe("importMonitorsBodyValidation", () => {
		it("defaults proxyMode to inherit on import", () => {
			const parsed = importMonitorsBodyValidation.parse({ monitors: [baseHttpBody] });

			expect(parsed.monitors[0].proxyMode).toBe("inherit");
		});

		it("rejects an imported monitor with custom mode and no proxyId", () => {
			expect(() => importMonitorsBodyValidation.parse({ monitors: [{ ...baseHttpBody, proxyMode: "custom" }] })).toThrow();
		});
	});
});

describe("monitorValidation — Docker host url", () => {
	const baseDockerBody = {
		name: "Docker host check",
		type: "docker" as const,
		url: "unix:///var/run/docker.sock",
	};

	describe("createMonitorBodyValidation", () => {
		it("accepts the default unix socket url", () => {
			const parsed = createMonitorBodyValidation.parse(baseDockerBody);
			expect(parsed.url).toBe("unix:///var/run/docker.sock");
		});

		it("accepts a bare absolute socket path", () => {
			const parsed = createMonitorBodyValidation.parse({ ...baseDockerBody, url: "/run/docker.sock" });
			expect(parsed.url).toBe("/run/docker.sock");
		});

		it("accepts tcp:// and https:// engine urls with an optional port and trailing slash", () => {
			const fixture = (name: string) => readFileSync(new URL(`../../fixtures/docker-tls/${name}`, import.meta.url), "utf8");
			const tlsFields = { dockerTlsCa: fixture("ca.pem"), dockerTlsCert: fixture("client-cert.pem"), dockerTlsKey: fixture("client-key.pem") };
			for (const url of ["tcp://host", "tcp://host:2376", "https://host:2377", "tcp://host/"]) {
				expect(createMonitorBodyValidation.parse({ ...baseDockerBody, ...tlsFields, url }).url).toBe(url);
			}
		});

		it("accepts a Capture Docker metric endpoint with a secret", () => {
			const url = "http://capture:59232/api/v1/metrics/docker";
			const parsed = createMonitorBodyValidation.parse({ ...baseDockerBody, url, secret: "capture-secret" });
			expect(parsed.url).toBe(url);
		});

		it("requires a secret for a Capture Docker endpoint", () => {
			expect(() => createMonitorBodyValidation.parse({ ...baseDockerBody, url: "https://capture.example.com/api/v1/metrics/docker" })).toThrow(
				"Capture API secret is required"
			);
		});

		it("rejects container names and unsupported engine urls", () => {
			for (const badUrl of [
				"my-container",
				"http://host",
				"host:2376",
				"tcp://host/x",
				"tcp://host:abc",
				"ssh://deploy@host",
				"unix://relative/path",
				"",
			]) {
				expect(() => createMonitorBodyValidation.parse({ ...baseDockerBody, url: badUrl })).toThrow();
			}
		});

		it("does not apply docker url rules to other monitor types", () => {
			const parsed = createMonitorBodyValidation.parse({ name: "HTTP check", type: "http", url: "https://example.com" });
			expect(parsed.url).toBe("https://example.com");
		});
	});

	describe("editMonitorBodyValidation", () => {
		it("allows a docker edit without a url (partial edit)", () => {
			const parsed = editMonitorBodyValidation.parse({ type: "docker", name: "renamed" });
			expect(parsed.url).toBeUndefined();
		});

		it("rejects a docker edit with an invalid url", () => {
			expect(() => editMonitorBodyValidation.parse({ type: "docker", url: "my-container" })).toThrow();
		});

		it("rejects a docker edit with an ssh url", () => {
			expect(() => editMonitorBodyValidation.parse({ type: "docker", url: "ssh://deploy@host" })).toThrow();
		});
	});

	describe("importMonitorsBodyValidation", () => {
		it("accepts an imported docker monitor with a socket url", () => {
			const parsed = importMonitorsBodyValidation.parse({ monitors: [baseDockerBody] });
			expect(parsed.monitors[0].url).toBe("unix:///var/run/docker.sock");
		});

		it("accepts an imported Capture Docker monitor with a secret", () => {
			const parsed = importMonitorsBodyValidation.parse({
				monitors: [{ ...baseDockerBody, url: "http://capture:59232/api/v1/metrics/docker", secret: "capture-secret" }],
			});
			expect(parsed.monitors[0].secret).toBe("capture-secret");
		});

		it("rejects an imported docker monitor with a container-name url", () => {
			expect(() => importMonitorsBodyValidation.parse({ monitors: [{ ...baseDockerBody, url: "my-container" }] })).toThrow();
		});
	});
});

describe("monitorValidation — Docker TLS credentials", () => {
	const fixture = (name: string) => readFileSync(new URL(`../../fixtures/docker-tls/${name}`, import.meta.url), "utf8");
	const CA = fixture("ca.pem");
	const CLIENT_CERT = fixture("client-cert.pem");
	const CLIENT_KEY = fixture("client-key.pem");
	const OTHER_KEY = fixture("other-key.pem");
	const ENCRYPTED_KEY = fixture("encrypted-key.pem");

	const baseTlsBody = {
		name: "Docker TLS check",
		type: "docker" as const,
		url: "tcp://host:2376",
	};
	const fullTlsBody = { ...baseTlsBody, dockerTlsCa: CA, dockerTlsCert: CLIENT_CERT, dockerTlsKey: CLIENT_KEY };

	const issuesFor = (result: ReturnType<typeof createMonitorBodyValidation.safeParse>) =>
		result.success ? [] : result.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }));

	describe("createMonitorBodyValidation", () => {
		it("accepts a CA, client certificate, and matching key", () => {
			const parsed = createMonitorBodyValidation.parse(fullTlsBody);
			expect(parsed.dockerTlsCa).toBe(CA);
			expect(parsed.dockerTlsCert).toBe(CLIENT_CERT);
			expect(parsed.dockerTlsKey).toBe(CLIENT_KEY);
		});

		it("does not require TLS fields for a socket url", () => {
			expect(createMonitorBodyValidation.safeParse({ ...baseTlsBody, url: "unix:///var/run/docker.sock" }).success).toBe(true);
		});

		it("does not require TLS fields for a tcp url with TLS turned off", () => {
			const parsed = createMonitorBodyValidation.parse({ ...baseTlsBody, url: "tcp://host:2375", dockerTlsEnabled: false });
			expect(parsed.dockerTlsEnabled).toBe(false);
		});

		it("still requires TLS fields for a tcp url with TLS turned on", () => {
			const issues = issuesFor(createMonitorBodyValidation.safeParse({ ...baseTlsBody, dockerTlsEnabled: true }));
			expect(issues.map((issue) => issue.path)).toEqual(expect.arrayContaining(["dockerTlsCert", "dockerTlsKey", "dockerTlsCa"]));
		});

		it("rejects turning TLS off for an https url", () => {
			const issues = issuesFor(createMonitorBodyValidation.safeParse({ ...fullTlsBody, url: "https://host:2376", dockerTlsEnabled: false }));
			expect(issues).toEqual([{ path: "dockerTlsEnabled", message: "TLS can only be turned off for a tcp:// Docker host" }]);
		});

		it("requires the client certificate, key, and CA for a TLS url", () => {
			const issues = issuesFor(createMonitorBodyValidation.safeParse(baseTlsBody));
			expect(issues).toEqual(
				expect.arrayContaining([
					{ path: "dockerTlsCert", message: "TLS certificate is required for a TLS Docker host" },
					{ path: "dockerTlsKey", message: "TLS key is required for a TLS Docker host" },
					{ path: "dockerTlsCa", message: "CA certificate is required unless TLS errors are ignored" },
				])
			);
		});

		it("makes the CA optional when TLS errors are ignored", () => {
			const result = createMonitorBodyValidation.safeParse({
				...baseTlsBody,
				ignoreTlsErrors: true,
				dockerTlsCert: CLIENT_CERT,
				dockerTlsKey: CLIENT_KEY,
			});
			expect(result.success).toBe(true);
		});

		it("still requires the client certificate and key when TLS errors are ignored", () => {
			const issues = issuesFor(createMonitorBodyValidation.safeParse({ ...baseTlsBody, ignoreTlsErrors: true }));
			expect(issues.map((issue) => issue.path)).toEqual(expect.arrayContaining(["dockerTlsCert", "dockerTlsKey"]));
			expect(issues.map((issue) => issue.path)).not.toContain("dockerTlsCa");
		});

		it("rejects a CA that is not a PEM certificate", () => {
			const issues = issuesFor(createMonitorBodyValidation.safeParse({ ...fullTlsBody, dockerTlsCa: "not a certificate" }));
			expect(issues).toEqual([{ path: "dockerTlsCa", message: "No certificate found; expected one or more PEM CERTIFICATE blocks" }]);
		});

		it("rejects a client certificate that is not a PEM certificate", () => {
			const issues = issuesFor(createMonitorBodyValidation.safeParse({ ...fullTlsBody, dockerTlsCert: "not a certificate" }));
			expect(issues).toEqual([{ path: "dockerTlsCert", message: "No certificate found; expected one or more PEM CERTIFICATE blocks" }]);
		});

		it("rejects a key that is not a PEM private key", () => {
			const issues = issuesFor(createMonitorBodyValidation.safeParse({ ...fullTlsBody, dockerTlsKey: "not a key" }));
			expect(issues).toEqual([{ path: "dockerTlsKey", message: "Private key is not valid PEM" }]);
		});

		it("rejects an encrypted private key", () => {
			const issues = issuesFor(createMonitorBodyValidation.safeParse({ ...fullTlsBody, dockerTlsKey: ENCRYPTED_KEY }));
			expect(issues).toEqual([{ path: "dockerTlsKey", message: "Encrypted private keys are not supported; remove the passphrase first" }]);
		});

		it("rejects a key that does not match the client certificate", () => {
			const issues = issuesFor(createMonitorBodyValidation.safeParse({ ...fullTlsBody, dockerTlsKey: OTHER_KEY }));
			expect(issues).toEqual([{ path: "dockerTlsKey", message: "Key does not match certificate" }]);
		});

		it("accepts a CA bundle with more than one certificate", () => {
			const result = createMonitorBodyValidation.safeParse({ ...fullTlsBody, dockerTlsCa: `${CA}\n${CLIENT_CERT}` });
			expect(result.success).toBe(true);
		});
	});

	describe("editMonitorBodyValidation", () => {
		it("accepts a TLS url without a key so a stored key is kept", () => {
			const result = editMonitorBodyValidation.safeParse({ ...baseTlsBody, dockerTlsCa: CA, dockerTlsCert: CLIENT_CERT });
			expect(result.success).toBe(true);
		});

		it("accepts a blank key so a stored key is kept", () => {
			const result = editMonitorBodyValidation.safeParse({ ...baseTlsBody, dockerTlsCa: CA, dockerTlsCert: CLIENT_CERT, dockerTlsKey: "" });
			expect(result.success).toBe(true);
		});

		it("does not require TLS fields when TLS is turned off", () => {
			expect(editMonitorBodyValidation.safeParse({ ...baseTlsBody, dockerTlsEnabled: false }).success).toBe(true);
		});

		it.each([true, false])("requires type and url when dockerTlsEnabled is %s", (dockerTlsEnabled) => {
			const issues = issuesFor(editMonitorBodyValidation.safeParse({ dockerTlsEnabled }));
			expect(issues.map((issue) => issue.path)).toEqual(expect.arrayContaining(["type", "url"]));
		});

		it.each(["dockerTlsCa", "dockerTlsCert", "dockerTlsKey"])("requires type and url when %s is sent", (field) => {
			const issues = issuesFor(editMonitorBodyValidation.safeParse({ [field]: "" }));
			expect(issues.map((issue) => issue.path)).toEqual(expect.arrayContaining(["type", "url"]));
		});

		it("requires the url when credentials are sent with only the type", () => {
			const issues = issuesFor(
				editMonitorBodyValidation.safeParse({ type: "docker", dockerTlsCa: CA, dockerTlsCert: CLIENT_CERT, dockerTlsKey: CLIENT_KEY })
			);
			expect(issues.map((issue) => issue.path)).toEqual(["url"]);
		});

		it("requires the type when credentials are sent with only the url", () => {
			const issues = issuesFor(
				editMonitorBodyValidation.safeParse({ url: "tcp://host:2376", dockerTlsCa: CA, dockerTlsCert: CLIENT_CERT, dockerTlsKey: CLIENT_KEY })
			);
			expect(issues.map((issue) => issue.path)).toEqual(["type"]);
		});

		it("does not require type and url when no Docker TLS field is sent", () => {
			expect(editMonitorBodyValidation.safeParse({ name: "renamed" }).success).toBe(true);
		});

		it("still requires the client certificate and CA", () => {
			const issues = issuesFor(editMonitorBodyValidation.safeParse(baseTlsBody));
			expect(issues.map((issue) => issue.path)).toEqual(expect.arrayContaining(["dockerTlsCert", "dockerTlsCa"]));
			expect(issues.map((issue) => issue.path)).not.toContain("dockerTlsKey");
		});

		it("validates a replacement key against the client certificate", () => {
			const issues = issuesFor(
				editMonitorBodyValidation.safeParse({ ...baseTlsBody, dockerTlsCa: CA, dockerTlsCert: CLIENT_CERT, dockerTlsKey: OTHER_KEY })
			);
			expect(issues).toEqual([{ path: "dockerTlsKey", message: "Key does not match certificate" }]);
		});
	});

	describe("importMonitorsBodyValidation", () => {
		it("keeps a CA, client certificate, and matching key on an imported monitor", () => {
			const parsed = importMonitorsBodyValidation.parse({ monitors: [fullTlsBody] });
			expect(parsed.monitors[0].dockerTlsCa).toBe(CA);
			expect(parsed.monitors[0].dockerTlsCert).toBe(CLIENT_CERT);
			expect(parsed.monitors[0].dockerTlsKey).toBe(CLIENT_KEY);
		});

		it("accepts a monitor in the shape the export returns", () => {
			const exported = { ...fullTlsBody, id: "65f1c2a4d8b9e01234567892", dockerTlsKeySet: true, secretSet: false, status: "up", recentChecks: [] };

			const parsed = importMonitorsBodyValidation.parse({ monitors: [exported] });

			expect(parsed.monitors[0].dockerTlsKey).toBe(CLIENT_KEY);
			expect(parsed.monitors[0]).not.toHaveProperty("dockerTlsKeySet");
		});

		it("rejects an imported TLS host without a key", () => {
			const result = importMonitorsBodyValidation.safeParse({ monitors: [{ ...baseTlsBody, dockerTlsCa: CA, dockerTlsCert: CLIENT_CERT }] });

			expect(result.success).toBe(false);
			expect(result.error?.issues.map((issue) => issue.path.join("."))).toContain("monitors.0.dockerTlsKey");
		});

		it("rejects an imported key that does not match its certificate", () => {
			const result = importMonitorsBodyValidation.safeParse({ monitors: [{ ...fullTlsBody, dockerTlsKey: OTHER_KEY }] });

			expect(result.success).toBe(false);
			expect(result.error?.issues.map((issue) => issue.path.join("."))).toContain("monitors.0.dockerTlsKey");
		});

		it("does not require TLS fields for an imported socket host", () => {
			const result = importMonitorsBodyValidation.safeParse({ monitors: [{ ...baseTlsBody, url: "unix:///var/run/docker.sock" }] });

			expect(result.success).toBe(true);
		});
	});
});

describe("monitorValidation — docker alert switches", () => {
	describe("createMonitorBodyValidation", () => {
		it("retains dockerAlertOnStopped and dockerAlertOnUnhealthy on a docker monitor", () => {
			const parsed = createMonitorBodyValidation.parse({
				name: "Docker host",
				type: "docker",
				url: "unix:///var/run/docker.sock",
				dockerAlertOnStopped: true,
				dockerAlertOnUnhealthy: true,
			});

			expect(parsed.dockerAlertOnStopped).toBe(true);
			expect(parsed.dockerAlertOnUnhealthy).toBe(true);
		});

		it("leaves the switches undefined when omitted", () => {
			const parsed = createMonitorBodyValidation.parse({
				name: "Docker host",
				type: "docker",
				url: "unix:///var/run/docker.sock",
			});

			expect(parsed.dockerAlertOnStopped).toBeUndefined();
			expect(parsed.dockerAlertOnUnhealthy).toBeUndefined();
		});
	});

	describe("editMonitorBodyValidation", () => {
		it("retains dockerAlertOnStopped and dockerAlertOnUnhealthy on edits", () => {
			const parsed = editMonitorBodyValidation.parse({
				dockerAlertOnStopped: true,
				dockerAlertOnUnhealthy: false,
			});

			expect(parsed.dockerAlertOnStopped).toBe(true);
			expect(parsed.dockerAlertOnUnhealthy).toBe(false);
		});
	});
});

describe("monitorValidation — heartbeat", () => {
	const heartbeatBody = { name: "Nightly backup", type: "heartbeat" as const, interval: 3600000 };
	const createBody = { ...heartbeatBody, heartbeatSlug: "nightly-backup" };
	const badSlugs = ["Nightly", "nightly_backup", "-backup", "backup-", "night--backup", "a".repeat(65)];

	const issuePaths = (result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) =>
		(result.error?.issues ?? []).map((issue) => issue.path.join("."));

	const importOne = (monitor: Record<string, unknown>) => importMonitorsBodyValidation.safeParse({ monitors: [monitor] });

	describe("createMonitorBodyValidation", () => {
		it("accepts a heartbeat without a url and defaults it to empty", () => {
			const parsed = createMonitorBodyValidation.parse(createBody);

			expect(parsed.url).toBe("");
		});

		it("requires a slug on a heartbeat", () => {
			expect(issuePaths(createMonitorBodyValidation.safeParse(heartbeatBody))).toContain("heartbeatSlug");
			expect(issuePaths(createMonitorBodyValidation.safeParse({ ...heartbeatBody, heartbeatSlug: "" }))).toContain("heartbeatSlug");
		});

		it("does not require a slug for other types", () => {
			expect(issuePaths(createMonitorBodyValidation.safeParse({ name: "Site", type: "http", url: "https://example.com" }))).not.toContain(
				"heartbeatSlug"
			);
		});

		it.each(badSlugs)("rejects the slug %j", (heartbeatSlug) => {
			expect(issuePaths(createMonitorBodyValidation.safeParse({ ...heartbeatBody, heartbeatSlug }))).toContain("heartbeatSlug");
		});

		it("still requires a url for other types", () => {
			expect(issuePaths(createMonitorBodyValidation.safeParse({ name: "Site", type: "http" }))).toContain("url");
			expect(issuePaths(createMonitorBodyValidation.safeParse({ name: "Site", type: "http", url: " " }))).toContain("url");
		});

		it("rejects geo checks and a custom proxy on a heartbeat", () => {
			expect(issuePaths(createMonitorBodyValidation.safeParse({ ...createBody, geoCheckEnabled: true }))).toContain("geoCheckEnabled");
			expect(issuePaths(createMonitorBodyValidation.safeParse({ ...createBody, proxyMode: "custom" }))).toContain("proxyMode");
		});
	});

	describe("editMonitorBodyValidation", () => {
		it("accepts a partial edit that leaves the url out", () => {
			expect(editMonitorBodyValidation.safeParse({ type: "http", name: "x" }).success).toBe(true);
		});

		it("rejects an edit that sends an empty url for a non-heartbeat type", () => {
			expect(issuePaths(editMonitorBodyValidation.safeParse({ type: "http", url: "" }))).toContain("url");
		});

		it("rejects geo checks and a custom proxy on a heartbeat", () => {
			expect(issuePaths(editMonitorBodyValidation.safeParse({ type: "heartbeat", geoCheckEnabled: true }))).toContain("geoCheckEnabled");
			expect(issuePaths(editMonitorBodyValidation.safeParse({ type: "heartbeat", proxyMode: "custom" }))).toContain("proxyMode");
		});

		it("accepts an edit that leaves the slug out", () => {
			expect(editMonitorBodyValidation.safeParse({ type: "heartbeat", name: "x" }).success).toBe(true);
		});

		it.each(badSlugs)("rejects the slug %j", (heartbeatSlug) => {
			expect(issuePaths(editMonitorBodyValidation.safeParse({ type: "heartbeat", heartbeatSlug }))).toContain("heartbeatSlug");
		});
	});

	describe("importMonitorsBodyValidation", () => {
		it("accepts a heartbeat without a url and defaults it to empty", () => {
			const parsed = importMonitorsBodyValidation.parse({ monitors: [heartbeatBody] });

			expect(parsed.monitors[0].url).toBe("");
		});

		it("still requires a url for other types", () => {
			expect(issuePaths(importOne({ name: "Site", type: "http" }))).toContain("monitors.0.url");
			expect(issuePaths(importOne({ name: "Site", type: "http", url: " " }))).toContain("monitors.0.url");
		});

		it("rejects geo checks and a custom proxy on a heartbeat", () => {
			expect(issuePaths(importOne({ ...heartbeatBody, geoCheckEnabled: true }))).toContain("monitors.0.geoCheckEnabled");
			expect(issuePaths(importOne({ ...heartbeatBody, proxyMode: "custom" }))).toContain("monitors.0.proxyMode");
		});

		it("accepts a heartbeat without a slug, since import derives one from the name", () => {
			expect(importOne(heartbeatBody).success).toBe(true);
		});

		it("keeps a valid slug and rejects a malformed one", () => {
			expect(importMonitorsBodyValidation.parse({ monitors: [createBody] }).monitors[0]).toMatchObject({ heartbeatSlug: "nightly-backup" });
			expect(issuePaths(importOne({ ...heartbeatBody, heartbeatSlug: "Not_A_Slug" }))).toContain("monitors.0.heartbeatSlug");
		});
	});
});

describe("monitorValidation — request headers", () => {
	const baseHttpBody = { name: "HTTP check", type: "http" as const, url: "https://example.com" };
	const headers = [{ key: "X-Api-Key", value: "abc 123" }];

	it("keeps valid headers on create, edit and import", () => {
		expect(createMonitorBodyValidation.parse({ ...baseHttpBody, headers }).headers).toEqual(headers);
		expect(editMonitorBodyValidation.parse({ headers }).headers).toEqual(headers);
		expect(importMonitorsBodyValidation.parse({ monitors: [{ ...baseHttpBody, headers }] }).monitors[0].headers).toEqual(headers);
	});

	it("treats headers as optional, defaulting to none on import", () => {
		expect(createMonitorBodyValidation.parse(baseHttpBody).headers).toBeUndefined();
		expect(importMonitorsBodyValidation.parse({ monitors: [baseHttpBody] }).monitors[0].headers).toEqual([]);
	});

	it.each(["", "X Api Key", "X-Api-Key:", "X-Api-Key\n", "Ünicode"])("rejects the header name %j", (key) => {
		expect(createMonitorBodyValidation.safeParse({ ...baseHttpBody, headers: [{ key, value: "abc" }] }).success).toBe(false);
	});

	it.each(["abc\r\nX-Injected: 1", "café"])("rejects the header value %j", (value) => {
		expect(createMonitorBodyValidation.safeParse({ ...baseHttpBody, headers: [{ key: "X-Api-Key", value }] }).success).toBe(false);
		expect(editMonitorBodyValidation.safeParse({ headers: [{ key: "X-Api-Key", value }] }).success).toBe(false);
	});

	it("requires a value on create and import, but lets an edit send a blank value to keep the stored one", () => {
		const blank = [{ key: "X-Api-Key", value: "" }];
		expect(createMonitorBodyValidation.safeParse({ ...baseHttpBody, headers: blank }).success).toBe(false);
		expect(importMonitorsBodyValidation.safeParse({ monitors: [{ ...baseHttpBody, headers: blank }] }).success).toBe(false);
		expect(editMonitorBodyValidation.parse({ headers: blank }).headers).toEqual(blank);
	});

	const acceptedEverywhere = (candidate: { key: string; value: string }[]) => [
		createMonitorBodyValidation.safeParse({ ...baseHttpBody, headers: candidate }).success,
		editMonitorBodyValidation.safeParse({ headers: candidate }).success,
		importMonitorsBodyValidation.safeParse({ monitors: [{ ...baseHttpBody, headers: candidate }] }).success,
	];
	const numberedHeaders = (count: number) => Array.from({ length: count }, (_, index) => ({ key: `X-Header-${index}`, value: "abc" }));

	it("accepts the maximum number of headers and rejects one more", () => {
		expect(acceptedEverywhere(numberedHeaders(MONITOR_HEADERS_MAX))).toEqual([true, true, true]);
		expect(acceptedEverywhere(numberedHeaders(MONITOR_HEADERS_MAX + 1))).toEqual([false, false, false]);
	});

	it("accepts a header name at the maximum length and rejects a longer one", () => {
		const named = (length: number) => [{ key: "a".repeat(length), value: "abc" }];
		expect(acceptedEverywhere(named(MONITOR_HEADER_NAME_MAX_LENGTH))).toEqual([true, true, true]);
		expect(acceptedEverywhere(named(MONITOR_HEADER_NAME_MAX_LENGTH + 1))).toEqual([false, false, false]);
	});

	it("accepts a header value at the maximum length and rejects a longer one", () => {
		const valued = (length: number) => [{ key: "X-Api-Key", value: "a".repeat(length) }];
		expect(acceptedEverywhere(valued(MONITOR_HEADER_VALUE_MAX_LENGTH))).toEqual([true, true, true]);
		expect(acceptedEverywhere(valued(MONITOR_HEADER_VALUE_MAX_LENGTH + 1))).toEqual([false, false, false]);
	});

	it("rejects a header name that appears twice, ignoring case", () => {
		const duplicated = [
			{ key: "X-Api-Key", value: "abc" },
			{ key: "x-api-key", value: "def" },
		];
		expect(acceptedEverywhere(duplicated)).toEqual([false, false, false]);
	});

	it("rejects headers on a monitor that is not an http monitor", () => {
		const pingBody = { name: "Ping check", type: "ping" as const, url: "example.com" };
		expect(createMonitorBodyValidation.safeParse(pingBody).success).toBe(true);
		expect(createMonitorBodyValidation.safeParse({ ...pingBody, headers }).success).toBe(false);
		expect(importMonitorsBodyValidation.safeParse({ monitors: [{ ...pingBody, headers }] }).success).toBe(false);
		expect(editMonitorBodyValidation.safeParse({ type: "ping", headers }).success).toBe(false);
	});

	it("accepts an empty header list on a monitor that is not an http monitor", () => {
		const pingBody = { name: "Ping check", type: "ping" as const, url: "example.com", headers: [] };
		expect(createMonitorBodyValidation.safeParse(pingBody).success).toBe(true);
		expect(importMonitorsBodyValidation.safeParse({ monitors: [pingBody] }).success).toBe(true);
		expect(editMonitorBodyValidation.safeParse({ type: "ping", headers: [] }).success).toBe(true);
	});

	it("points the header type error at the headers field", () => {
		const result = editMonitorBodyValidation.safeParse({ type: "hardware", headers });
		expect(result.error?.issues.map((issue) => issue.path)).toEqual([["headers"]]);
	});

	it.each(ForbiddenMonitorHeaderNames)("rejects the request-managed header %s", (key) => {
		expect(acceptedEverywhere([{ key, value: "abc" }])).toEqual([false, false, false]);
	});

	it("rejects a request-managed header whatever its case", () => {
		expect(acceptedEverywhere([{ key: "Content-Length", value: "5" }])).toEqual([false, false, false]);
		expect(acceptedEverywhere([{ key: "TRANSFER-ENCODING", value: "chunked" }])).toEqual([false, false, false]);
	});

	it("accepts a Host header", () => {
		expect(acceptedEverywhere([{ key: "Host", value: "internal.example" }])).toEqual([true, true, true]);
	});

	it("reports a missing value, not an invalid one, for a blank header value on create", () => {
		const result = createMonitorBodyValidation.safeParse({ ...baseHttpBody, headers: [{ key: "X-Api-Key", value: "" }] });
		expect(result.error?.issues.map((issue) => issue.message)).toContain("Header value is required");
	});

	it("points the duplicate error at the repeated header", () => {
		const result = editMonitorBodyValidation.safeParse({
			headers: [
				{ key: "X-Api-Key", value: "" },
				{ key: "x-api-key", value: "" },
			],
		});
		expect(result.error?.issues.map((issue) => issue.path)).toEqual([["headers", 1, "key"]]);
	});
});

describe("monitorValidation — status window", () => {
	describe("createMonitorBodyValidation", () => {
		it("defaults the size to 5 and the threshold to 60", () => {
			const parsed = createMonitorBodyValidation.parse({ name: "API", type: "http", url: "https://example.com" });

			expect(parsed.statusWindowSize).toBe(5);
			expect(parsed.statusWindowThreshold).toBe(60);
		});
	});

	describe("editMonitorBodyValidation", () => {
		it("leaves the size and the threshold out when the edit does not send them", () => {
			const parsed = editMonitorBodyValidation.parse({ name: "API" });

			expect(parsed).not.toHaveProperty("statusWindowSize");
			expect(parsed).not.toHaveProperty("statusWindowThreshold");
		});

		it("keeps the size and the threshold an edit sends", () => {
			const parsed = editMonitorBodyValidation.parse({ statusWindowSize: 10, statusWindowThreshold: 80 });

			expect(parsed.statusWindowSize).toBe(10);
			expect(parsed.statusWindowThreshold).toBe(80);
		});

		it.each([
			["a size of 0", { statusWindowSize: 0 }],
			["a size of 21", { statusWindowSize: 21 }],
			["a threshold of 0", { statusWindowThreshold: 0 }],
			["a threshold of 101", { statusWindowThreshold: 101 }],
		])("rejects %s", (_label, body) => {
			expect(() => editMonitorBodyValidation.parse(body)).toThrow();
		});
	});
});

describe("monitorValidation — secret", () => {
	describe("editMonitorBodyValidation", () => {
		it("accepts clearSecret alone", () => {
			expect(editMonitorBodyValidation.parse({ clearSecret: true })).toEqual({ clearSecret: true });
		});

		it("accepts a secret alone", () => {
			expect(editMonitorBodyValidation.parse({ secret: "new-secret" })).toEqual({ secret: "new-secret" });
		});

		it.each(["", "   "])("accepts clearSecret with the blank secret %j", (secret) => {
			expect(editMonitorBodyValidation.safeParse({ secret, clearSecret: true }).success).toBe(true);
		});

		it("accepts a secret with clearSecret false", () => {
			expect(editMonitorBodyValidation.safeParse({ secret: "new-secret", clearSecret: false }).success).toBe(true);
		});

		it("rejects a secret sent with clearSecret", () => {
			const result = editMonitorBodyValidation.safeParse({ secret: "new-secret", clearSecret: true });

			expect(result.success).toBe(false);
			expect(result.error?.issues).toEqual([expect.objectContaining({ path: ["clearSecret"], message: "Send secret or clearSecret, not both" })]);
		});

		it("rejects a clearSecret that is not a boolean", () => {
			expect(editMonitorBodyValidation.safeParse({ clearSecret: "yes" }).success).toBe(false);
		});

		it("still reads its fields as an object schema", () => {
			expect(Object.keys(editMonitorBodyValidation.shape)).toEqual(expect.arrayContaining(["secret", "clearSecret"]));
		});
	});

	describe("createMonitorBodyValidation", () => {
		it("drops a clearSecret sent on create", () => {
			const parsed = createMonitorBodyValidation.parse({ name: "x", type: "http", url: "https://example.com", clearSecret: true });

			expect(parsed).not.toHaveProperty("clearSecret");
		});
	});
});

const GROUP_ID = "64f1a2b3c4d5e6f7a8b9c0d1";

describe.each([
	["getMonitorsByTeamIdQueryValidation", getMonitorsByTeamIdQueryValidation],
	["getMonitorsWithChecksQueryValidation", getMonitorsWithChecksQueryValidation],
])("%s: group", (_name, schema) => {
	it("leaves group undefined when it is not sent", () => {
		expect(schema.parse({}).group).toBeUndefined();
	});

	it("accepts a group id", () => {
		expect(schema.parse({ group: GROUP_ID }).group).toBe(GROUP_ID);
	});

	it("keeps an empty value, which asks for monitors in no group", () => {
		expect(schema.parse({ group: "" }).group).toBe("");
	});

	it.each([
		["a group name", "Websites"],
		["an id that is too short", "64f1a2b3"],
		["an id with a character that is not hex", "64f1a2b3c4d5e6f7a8b9c0dz"],
		["spaces", "   "],
	])("rejects %s", (_case, group) => {
		expect(schema.safeParse({ group }).success).toBe(false);
	});

	it("rejects a repeated parameter", () => {
		expect(schema.safeParse({ group: [GROUP_ID, GROUP_ID] }).success).toBe(false);
	});
});

describe("editMonitorBodyValidation: groupId", () => {
	it("keeps a group id", () => {
		expect(editMonitorBodyValidation.parse({ groupId: GROUP_ID }).groupId).toBe(GROUP_ID);
	});

	it.each([null, ""])("reads %j as no group", (groupId) => {
		expect(editMonitorBodyValidation.parse({ groupId }).groupId).toBeNull();
	});

	it("leaves groupId out when it is not sent, so the monitor's group is not changed", () => {
		expect("groupId" in editMonitorBodyValidation.parse({})).toBe(false);
	});

	it.each(["Websites", "64f1a2b3", 5])("rejects %j", (groupId) => {
		expect(editMonitorBodyValidation.safeParse({ groupId }).success).toBe(false);
	});

	it("drops a group name, which monitors no longer have", () => {
		expect("group" in editMonitorBodyValidation.parse({ group: "Websites" })).toBe(false);
	});
});

describe("createMonitorBodyValidation: groupId", () => {
	const body = { name: "API", type: "http", url: "https://example.com" };

	it("keeps a group id", () => {
		expect(createMonitorBodyValidation.parse({ ...body, groupId: GROUP_ID }).groupId).toBe(GROUP_ID);
	});

	it.each([null, ""])("reads %j as no group", (groupId) => {
		expect(createMonitorBodyValidation.parse({ ...body, groupId }).groupId).toBeNull();
	});

	it("rejects a malformed id", () => {
		expect(createMonitorBodyValidation.safeParse({ ...body, groupId: "Websites" }).success).toBe(false);
	});

	it("drops a group name", () => {
		expect("group" in createMonitorBodyValidation.parse({ ...body, group: "Websites" })).toBe(false);
	});
});

describe("hardware alert thresholds", () => {
	const hardwareBody = { name: "Server", type: "hardware", url: "http://server:59232/api/v1/metrics", secret: "secret" };

	it("defaults to 80 for a new monitor", () => {
		expect(createMonitorBodyValidation.parse(hardwareBody)).toMatchObject({
			cpuAlertThreshold: 80,
			memoryAlertThreshold: 80,
			diskAlertThreshold: 80,
			tempAlertThreshold: 80,
		});
	});

	it("keeps the thresholds sent with a new monitor", () => {
		const thresholds = { cpuAlertThreshold: 100, memoryAlertThreshold: 60, diskAlertThreshold: 0, tempAlertThreshold: 120 };

		expect(createMonitorBodyValidation.parse({ ...hardwareBody, ...thresholds })).toMatchObject(thresholds);
	});

	it("does not add thresholds when editing a monitor", () => {
		const parsed = editMonitorBodyValidation.parse({ name: "Renamed" });

		expect(Object.keys(parsed).filter((key) => key.endsWith("AlertThreshold"))).toEqual([]);
	});
});
