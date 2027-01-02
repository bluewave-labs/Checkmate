import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import http from "http";
import type { AddressInfo } from "net";
import zlib from "zlib";
import got from "got";
import jmespath from "jmespath";
import { HttpProvider, MAX_RESPONSE_BYTES } from "../../src/service/networkProviders/HttpProvider.ts";
import { AdvancedMatcher } from "../../src/service/networkProviders/AdvancedMatcher.ts";
import type { CheckContext } from "../../src/types/network.ts";
import type { Monitor } from "../../src/domain/monitors/monitor.type.ts";

const oversized = Buffer.alloc(MAX_RESPONSE_BYTES * 4, "a");
const bodies: Record<string, Buffer> = {
	"/plain": oversized,
	"/gzip": zlib.gzipSync(oversized),
	"/gzip-cookie": zlib.gzipSync(oversized),
	"/gzip-json": zlib.gzipSync(oversized),
	"/gzip-error": zlib.gzipSync(oversized),
	"/small": Buffer.from("hello"),
	"/at-limit": Buffer.alloc(MAX_RESPONSE_BYTES, "a"),
	"/over-limit": Buffer.alloc(MAX_RESPONSE_BYTES + 1, "a"),
};

let server: http.Server;
let baseUrl: string;
let requests = 0;

beforeAll(async () => {
	server = http.createServer((req, res) => {
		requests += 1;
		const path = req.url as string;
		if (path.startsWith("/gzip")) res.setHeader("content-encoding", "gzip");
		if (path === "/gzip-error") res.statusCode = 500;
		if (path === "/gzip-cookie") res.setHeader("set-cookie", "session=abc");
		if (path === "/login") {
			res.writeHead(302, { "set-cookie": ["session=abc; Path=/", "invalid; Domain=other.example"], location: "/echo-cookie" });
			res.end();
			return;
		}
		if (path === "/retry") {
			if (!req.headers.cookie?.includes("pass=1")) {
				res.writeHead(503, { "set-cookie": "pass=1; Path=/", "retry-after": "0" });
				res.end();
				return;
			}
			res.end("passed");
			return;
		}
		if (path === "/challenge") {
			if (!req.headers.cookie?.includes("sid=1")) {
				res.writeHead(302, { "set-cookie": "sid=1; Path=/", location: "/challenge" });
				res.end();
				return;
			}
			res.end(req.headers.cookie);
			return;
		}
		if (path === "/to-other-site") {
			res.writeHead(302, { location: `${baseUrl.replace("127.0.0.1", "localhost")}/login` });
			res.end();
			return;
		}
		if (path === "/round-trip") {
			res.writeHead(302, { "set-cookie": "a=1; Path=/", location: `${baseUrl.replace("127.0.0.1", "localhost")}/back` });
			res.end();
			return;
		}
		if (path === "/back") {
			res.writeHead(302, { location: `${baseUrl}/echo-cookie` });
			res.end();
			return;
		}
		if (path === "/round-trip-twice") {
			res.writeHead(302, { "set-cookie": "a=1; Path=/", location: `${baseUrl.replace("127.0.0.1", "localhost")}/back-to-second` });
			res.end();
			return;
		}
		if (path === "/back-to-second") {
			res.writeHead(302, { location: `${baseUrl}/second` });
			res.end();
			return;
		}
		if (path === "/second") {
			res.writeHead(302, { "set-cookie": "b=2; Path=/", location: "/echo-cookie" });
			res.end();
			return;
		}
		if (path === "/echo-cookie") {
			res.end(req.headers.cookie ?? "none");
			return;
		}
		res.setHeader("content-type", path === "/gzip-json" ? "application/json" : "text/html");
		res.end(bodies[path]);
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
	server.closeAllConnections();
	await new Promise((resolve) => server.close(resolve));
});

const check = (path: string, overrides: Partial<Monitor> = {}, ctx?: CheckContext) => {
	const provider = new HttpProvider(got, new AdvancedMatcher(jmespath));
	const monitor = {
		id: "mon-1",
		teamId: "team-1",
		type: "http",
		url: `${baseUrl}${path}`,
		method: "GET",
		customUpCodes: [],
		...overrides,
	} as Monitor;
	return provider.handle(monitor, ctx);
};

describe("HTTP response size limit", () => {
	it("reads a small response in full", async () => {
		expect(await check("/small")).toMatchObject({ status: true, code: 200, payload: "hello" });
	});

	it.each(["/plain", "/gzip", "/gzip-cookie"])("keeps the monitor up and drops the body of an oversized response (%s)", async (path) => {
		requests = 0;

		expect(await check(path)).toMatchObject({ status: true, code: 200, message: "OK", payload: null });
		expect(requests).toBe(1);
	});

	it("reads a response of exactly the limit in full and stops one byte over it", async () => {
		const atLimit = await check("/at-limit");
		const overLimit = await check("/over-limit");

		expect(atLimit).toMatchObject({ status: true, code: 200 });
		expect(atLimit.payload).toHaveLength(MAX_RESPONSE_BYTES);
		expect(overLimit).toMatchObject({ status: true, code: 200, payload: null });
	});

	it("keeps the timings of an oversized response", async () => {
		const result = await check("/gzip");

		expect(result.timings?.phases.total).toBeGreaterThan(0);
		expect(result.responseTime).toBe(result.timings?.phases.total);
	});

	it.each(["hardware", "pagespeed", "docker"] as const)("fails an oversized response of a %s monitor, which needs the body", async (type) => {
		expect(await check("/gzip", { type })).toMatchObject({ status: false, message: "Response is larger than 10 MB, so its content was not checked" });
	});

	it("reports an oversized response that is not JSON as such when a JSON path is set", async () => {
		expect(await check("/gzip", { jsonPath: "a" })).toMatchObject({ status: false, message: "Response is not JSON" });
	});

	it("ignores a stored JSON path when advanced matching is off", async () => {
		expect(await check("/gzip-json", { jsonPath: "a", useAdvancedMatching: false })).toMatchObject({ status: true, message: "OK" });
	});

	it("sends cookies set by a redirect to the next page", async () => {
		expect(await check("/login")).toMatchObject({ status: true, payload: "session=abc" });
	});

	it("sends cookies set by an error response with the retry", async () => {
		expect(await check("/retry")).toMatchObject({ status: true, payload: "passed" });
	});

	it("keeps another site's cookies when the monitor has its own Cookie header", async () => {
		const ctx = { headers: [{ key: "Cookie", value: "mine=1" }] } as CheckContext;

		expect(await check("/to-other-site", {}, ctx)).toMatchObject({ status: true, payload: "session=abc" });
		expect(await check("/login", {}, ctx)).toMatchObject({ status: true, payload: "mine=1; session=abc" });
	});

	it("passes a cookie challenge when the monitor has its own Cookie header", async () => {
		const ctx = { headers: [{ key: "Cookie", value: "mine=1" }] } as CheckContext;

		expect(await check("/challenge", {}, ctx)).toMatchObject({ status: true, code: 200, payload: "mine=1; sid=1" });
	});

	it("sends cookies set by an error response with the retry when the monitor has its own Cookie header", async () => {
		const ctx = { headers: [{ key: "Cookie", value: "mine=1" }] } as CheckContext;

		expect(await check("/retry", {}, ctx)).toMatchObject({ status: true, payload: "passed" });
	});

	it("sends the site's own cookies after a visit to another site when the monitor has its own Cookie header", async () => {
		const ctx = { headers: [{ key: "Cookie", value: "mine=1" }] } as CheckContext;

		expect(await check("/round-trip", {}, ctx)).toMatchObject({ status: true, payload: "a=1" });
	});

	it("keeps the site's cookies up to date after a visit to another site when the monitor has its own Cookie header", async () => {
		const ctx = { headers: [{ key: "Cookie", value: "mine=1" }] } as CheckContext;

		expect(await check("/round-trip-twice", {}, ctx)).toMatchObject({ status: true, payload: "a=1; b=2" });
	});

	it("reports the status code of an oversized error response", async () => {
		expect(await check("/gzip-error")).toMatchObject({ status: false, code: 500, payload: null });
	});

	it("fails a content check on an oversized response and says why", async () => {
		const result = await check("/gzip", { useAdvancedMatching: true, matchMethod: "include", expectedValue: "a" });

		expect(result).toMatchObject({ status: false, code: 200, message: "Response is larger than 10 MB, so its content was not checked" });
	});
});
