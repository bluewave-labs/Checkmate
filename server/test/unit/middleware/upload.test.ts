import { afterEach, describe, expect, it } from "@jest/globals";
import express, { type ErrorRequestHandler } from "express";
import type { Server } from "http";
import type { AddressInfo } from "net";
import { imageUpload } from "../../../src/api/middleware/upload.ts";
import { handleErrors } from "../../../src/api/middleware/handleErrors.ts";
import { MAX_IMAGE_SIZE_BYTES, UploadFields, type UploadField } from "../../../src/types/upload.ts";
import { createMockLogger } from "../../helpers/createMockLogger.ts";

type Part = [name: string, value: string | Blob];

let server: Server | undefined;

afterEach(async () => {
	server?.closeAllConnections();
	await new Promise((resolve) => (server ? server.close(resolve) : resolve(undefined)));
	server = undefined;
});

const image = (size: number, type = "image/png") => new Blob([new Uint8Array(size)], { type });

const send = async (field: UploadField, parts: Part[]) => {
	const app = express();
	app.post("/", imageUpload(field), (req, res) => {
		res.json({ body: req.body, size: req.file?.size });
	});
	app.use(handleErrors(createMockLogger() as never) as ErrorRequestHandler);
	await new Promise<void>((resolve) => {
		server = app.listen(0, "127.0.0.1", () => resolve());
	});
	const form = new FormData();
	for (const [name, value] of parts) form.append(name, value);
	const { port } = server?.address() as AddressInfo;
	const res = await fetch(`http://127.0.0.1:${port}/`, { method: "POST", body: form });
	return { status: res.status, body: await res.json() };
};

describe("imageUpload middleware", () => {
	describe.each(UploadFields)("%s", (field) => {
		it.each(["image/jpeg", "image/png", "image/jpg"])("accepts %s", async (type) => {
			expect(await send(field, [[field, image(10, type)]])).toMatchObject({ status: 200, body: { size: 10 } });
		});

		it("rejects a file that is not an image with 415", async () => {
			expect((await send(field, [[field, image(10, "application/octet-stream")]])).status).toBe(415);
		});

		it("rejects an image over the size limit with 413", async () => {
			expect((await send(field, [[field, image(MAX_IMAGE_SIZE_BYTES + 1)]])).status).toBe(413);
		});

		it("rejects a second file with 400", async () => {
			const parts: Part[] = [
				[field, image(10)],
				[field, image(10)],
			];

			expect((await send(field, parts)).status).toBe(400);
		});

		it.each([
			["a deeply nested field name", `a${"[b]".repeat(20)}`],
			["a large array index", "a[100000]"],
			["a long field name", "a".repeat(200)],
		])("rejects %s with 400", async (_label, name) => {
			expect((await send(field, [[name, "1"]])).status).toBe(400);
		});
	});

	it("rejects too many fields on a profile form", async () => {
		const parts = Array.from({ length: 21 }, (_, i): Part => [`f${i}`, "1"]);

		expect((await send("profileImage", parts)).status).toBe(400);
	});

	it("rejects a long field value on a profile form", async () => {
		expect((await send("profileImage", [["firstName", "a".repeat(5000)]])).status).toBe(400);
	});

	it("accepts nested user fields and a role list on a profile form", async () => {
		const { body } = await send("profileImage", [
			["user[firstName]", "Ada"],
			["role[]", "user"],
			["role[]", "admin"],
		]);

		expect(body.body).toEqual({ user: { firstName: "Ada" }, role: ["user", "admin"] });
	});

	it("accepts a status page with many monitors and the longest custom CSS", async () => {
		const monitors = Array.from({ length: 1000 }, (_, i): Part => ["monitors[]", `m${i}`]);
		const { status, body } = await send("logo", [["customCSS", "\u20ac".repeat(100_000)], ...monitors]);

		expect(status).toBe(200);
		expect(body.body.monitors).toHaveLength(1000);
		expect(body.body.customCSS).toHaveLength(100_000);
	});
});
