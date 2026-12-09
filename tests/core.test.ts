import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../src/config.ts";
import { pick } from "../src/core/content/random.ts";
import { gather } from "../src/core/economy/loot.ts";
import { createLogger } from "../src/core/logger.ts";
import { formatDuration, usageFor } from "../src/core/theme.ts";
import { openDatabase, SCHEMA_VERSION } from "../src/db/index.ts";

const ENV_KEYS = [
	"DISCORD_TOKEN",
	"FLUXER_PREFIX",
	"DATABASE_PATH",
	"LOG_LEVEL",
	"STAMINA_MAX",
	"STAMINA_REGEN_INTERVAL_MS",
] as const;

const saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));

afterEach(() => {
	for (const key of ENV_KEYS) {
		const value = saved[key];
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	}
});

describe("configuration", () => {
	test("falls back to defaults", () => {
		for (const key of ENV_KEYS) delete process.env[key];
		const config = loadConfig();
		expect(config.fluxer.prefix).toBe("!");
		expect(config.economy).toEqual({ staminaMax: 100, staminaRegenIntervalMs: 60_000 });
		expect(config.logLevel).toBe("info");
	});

	test("reads overrides from the environment", () => {
		process.env.STAMINA_MAX = "50";
		process.env.STAMINA_REGEN_INTERVAL_MS = "1000";
		process.env.FLUXER_PREFIX = "?";
		process.env.LOG_LEVEL = "DEBUG";
		const config = loadConfig();
		expect(config.economy).toEqual({ staminaMax: 50, staminaRegenIntervalMs: 1000 });
		expect(config.fluxer.prefix).toBe("?");
		expect(config.logLevel).toBe("debug");
	});

	test("warns about an unknown log level", () => {
		process.env.LOG_LEVEL = "verbose";
		const config = loadConfig();
		expect(config.logLevel).toBe("info");
		expect(config.warnings).toEqual(['Unknown LOG_LEVEL "verbose", using "info".']);
	});

	test("rejects invalid numbers with a readable message", () => {
		process.env.STAMINA_MAX = "lots";
		expect(() => loadConfig()).toThrow("STAMINA_MAX must be a positive integer.");
		process.env.STAMINA_MAX = "0";
		expect(() => loadConfig()).toThrow("STAMINA_MAX must be a positive integer.");
	});
});

describe("logger", () => {
	test("filters messages below the configured level", () => {
		const log = spyOn(console, "log").mockImplementation(() => {});
		const warn = spyOn(console, "warn").mockImplementation(() => {});
		try {
			const logger = createLogger("warn");
			logger.debug("hidden");
			logger.info("hidden");
			logger.warn("shown");
			expect(log).not.toHaveBeenCalled();
			expect(warn).toHaveBeenCalledTimes(1);
			expect(String(warn.mock.calls[0]?.[0])).toContain("WARN  shown");
		} finally {
			log.mockRestore();
			warn.mockRestore();
		}
	});
});

describe("shared helpers", () => {
	test("formatDuration rounds partial seconds up", () => {
		expect(formatDuration(0)).toBe("now");
		expect(formatDuration(1)).toBe("1s");
		expect(formatDuration(90_000)).toBe("1m 30s");
		expect(formatDuration(3_600_000)).toBe("1h 0m");
		expect(formatDuration(90_000_000)).toBe("1d 1h");
	});

	test("usageFor follows the platform", () => {
		expect(usageFor({ platform: "discord" }, "hunt")).toBe("/hunt");
		expect(usageFor({ platform: "fluxer", prefix: "?" }, "hunt")).toBe("?bear hunt");
	});

	test("pick handles the end of the range", () => {
		expect(pick(["a", "b"], () => 0)).toBe("a");
		expect(pick(["a", "b"], () => 1)).toBe("b");
		expect(() => pick([], () => 0)).toThrow();
	});

	test("the schema is migrated once and recorded", () => {
		const directory = mkdtempSync(join(tmpdir(), "bear-bot-schema-"));
		const path = join(directory, "bot.db");
		const version = (db: ReturnType<typeof openDatabase>) =>
			(db.query("PRAGMA user_version").get() as { user_version: number }).user_version;
		try {
			const first = openDatabase(path);
			expect(version(first)).toBe(SCHEMA_VERSION);
			first.close();

			const second = openDatabase(path);
			expect(version(second)).toBe(SCHEMA_VERSION);
			second.close();
		} finally {
			rmSync(directory, { recursive: true });
		}
	});

	test("a database from a newer build is rejected", () => {
		const directory = mkdtempSync(join(tmpdir(), "bear-bot-newer-"));
		const path = join(directory, "bot.db");
		try {
			const db = openDatabase(path);
			db.exec(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
			db.close();
			expect(() => openDatabase(path)).toThrow("newer than this build");
		} finally {
			rmSync(directory, { recursive: true });
		}
	});

	test("gather survives an RNG that returns exactly 1", () => {
		expect(gather("hunt", () => 1)).toEqual([{ item: "golden_fish", qty: 1 }]);
		expect(gather("forage", () => 1)).toEqual([{ item: "honeycomb", qty: 1 }]);
	});
});
