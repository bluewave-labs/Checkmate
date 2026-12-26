import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import http from "http";
import type { AddressInfo } from "net";
import zlib from "zlib";
import got from "got";
import jmespath from "jmespath";
import { HttpProvider, MAX_RESPONSE_BYTES } from "../../src/service/networkProviders/HttpProvider.ts";
import { AdvancedMatcher } from "../../src/service/networkProviders/AdvancedMatcher.ts";
import type { Monitor } from "../../src/domain/monitors/monitor.type.ts";

const oversized = Buffer.alloc(MAX_RESPONSE_BYTES * 4, "a");
const bodies: Record<string, Buffer> = {
	"/plain": oversized,
	"/gzip": zlib.gzipSync(oversized),
	"/gzip-error": zlib.gzipSync(oversized),
	"/small": Buffer.from("hello"),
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
		res.setHeader("content-type", "text/html");
		res.end(bodies[path]);
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
	server.closeAllConnections();
	await new Promise((resolve) => server.close(resolve));
});

const check = (path: string, overrides: Partial<Monitor> = {}) => {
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
	return provider.handle(monitor);
};

describe("HTTP response size limit", () => {
	it("reads a small response in full", async () => {
		expect(await check("/small")).toMatchObject({ status: true, code: 200, payload: "hello" });
	});

	it.each(["/plain", "/gzip"])("keeps the monitor up and drops the body of an oversized response (%s)", async (path) => {
		requests = 0;

		expect(await check(path)).toMatchObject({ status: true, code: 200, message: "OK", payload: null });
		expect(requests).toBe(1);
	});

	it("reports the status code of an oversized error response", async () => {
		expect(await check("/gzip-error")).toMatchObject({ status: false, code: 500, payload: null });
	});

	it("fails a content check on an oversized response and says why", async () => {
		const result = await check("/gzip", { useAdvancedMatching: true, matchMethod: "include", expectedValue: "a" });

		expect(result).toMatchObject({ status: false, code: 200, message: "Response is larger than 10 MB, so its content was not checked" });
	});
});
