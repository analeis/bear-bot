import { expect, test } from "bun:test";
import { GifService } from "../src/core/gif/service.ts";

const url = "https://static.klipy.com/example.gif";

test("Klipy uses the GIF from its size-specific file object", async () => {
	const gif = new GifService({
		klipyAppKey: "test",
		fetchImpl: async () =>
			Response.json({ data: { data: [{ title: "A bear", file: { md: { gif: { url } } } }] } }),
	});
	expect(await gif.search("bear")).toEqual({ url, title: "A bear", provider: "klipy" });
});

test("configured providers and keyless fallback share a deadline", async () => {
	const signals = new Set<AbortSignal | null | undefined>();
	const gif = new GifService({
		klipyAppKey: "test",
		tenorApiKey: "test",
		giphyApiKey: "test",
		fetchImpl: async (request, options) => {
			signals.add(options?.signal);
			if (request.startsWith("https://giphy.com/")) {
				return new Response('<img src="https://media2.giphy.com/media/bear/giphy.gif">');
			}
			return new Response(null, { status: 503 });
		},
	});
	expect(await gif.search("bear")).toMatchObject({ provider: "giphy-public" });
	expect(signals.size).toBe(1);
	expect([...signals][0]).toBeInstanceOf(AbortSignal);
});

test("repeated searches reuse the cached result until it expires", async () => {
	let calls = 0;
	let now = 0;
	const gif = new GifService({
		klipyAppKey: "test",
		now: () => now,
		cacheTtlMs: 1000,
		fetchImpl: async () => {
			calls += 1;
			return Response.json({ data: { data: [{ file: { md: { gif: { url } } } }] } });
		},
	});

	await gif.search("bear");
	await gif.search("BEAR");
	expect(calls).toBe(1);

	now = 1001;
	await gif.search("bear");
	expect(calls).toBe(2);
});

test("failed lookups are not cached", async () => {
	let klipyCalls = 0;
	let succeed = false;
	const gif = new GifService({
		klipyAppKey: "test",
		fetchImpl: async (request) => {
			if (!request.startsWith("https://api.klipy.com")) return new Response(null, { status: 503 });
			klipyCalls += 1;
			return succeed
				? Response.json({ data: { data: [{ file: { md: { gif: { url } } } }] } })
				: new Response(null, { status: 503 });
		},
	});

	expect(await gif.search("bear")).toBeNull();
	succeed = true;
	expect(await gif.search("bear")).not.toBeNull();
	expect(klipyCalls).toBe(2);
});
