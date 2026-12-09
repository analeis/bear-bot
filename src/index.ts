#!/usr/bin/env bun
import { type Config, loadConfig } from "./config.ts";
import { createCommands } from "./core/commands/index.ts";
import { Economy } from "./core/economy/economy.ts";
import { GifService } from "./core/gif/service.ts";
import { createLogger } from "./core/logger.ts";
import { CommandRegistry } from "./core/registry.ts";
import { openDatabase } from "./db/index.ts";
import { DiscordAdapter } from "./platforms/discord.ts";
import { FluxerAdapter } from "./platforms/fluxer.ts";
import type { PlatformAdapter } from "./platforms/types.ts";

let config: Config;
try {
	config = loadConfig();
} catch (error) {
	console.error(`🐻 Configuration error: ${error instanceof Error ? error.message : error}`);
	process.exit(1);
}

const logger = createLogger(config.logLevel);
for (const warning of config.warnings) logger.warn(warning);

if (!config.discord.token && !config.fluxer.token) {
	logger.error("bear-bot needs DISCORD_TOKEN and/or FLUXER_TOKEN.");
	process.exit(1);
}

const database = openDatabase(config.databasePath);
const economy = new Economy(database, {
	staminaMax: config.economy.staminaMax,
	staminaRegenIntervalMs: config.economy.staminaRegenIntervalMs,
});
economy.pruneExpired();
const gif = new GifService({
	klipyAppKey: config.gif.klipyAppKey,
	tenorApiKey: config.gif.tenorApiKey,
	giphyApiKey: config.gif.giphyApiKey,
	customerId: config.gif.customerId,
});

// The registry is created after the commands, but the help command needs it,
// so it is resolved lazily through this getter.
let registry: CommandRegistry | undefined;
const deps = {
	economy,
	gif,
	registry: () => {
		if (!registry) throw new Error("Command registry is not ready yet");
		return registry;
	},
};
registry = new CommandRegistry(createCommands(deps), logger);

const adapters: PlatformAdapter[] = [];
if (config.discord.token) adapters.push(new DiscordAdapter(config.discord, registry, logger));
if (config.fluxer.token) adapters.push(new FluxerAdapter(config.fluxer, registry, logger));

let shuttingDown = false;
/** Upper bound for one adapter to disconnect; a hung client must not block exit. */
const STOP_TIMEOUT_MS = 5_000;
const shutdown = async (reason: string, exitCode = 0) => {
	if (shuttingDown) return;
	shuttingDown = true;
	logger.info(`Stopping bear-bot: ${reason}`);
	for (const adapter of adapters) {
		try {
			await Promise.race([
				adapter.stop(),
				new Promise<void>((resolve) => setTimeout(resolve, STOP_TIMEOUT_MS)),
			]);
		} catch (error) {
			logger.error(`${adapter.name} failed to stop cleanly:`, error);
		}
	}
	database.close();
	process.exit(exitCode);
};

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("uncaughtException", (error) => {
	logger.error("Uncaught exception", error);
	void shutdown("uncaught exception", 1);
});
process.on("unhandledRejection", (reason) => {
	logger.error("Unhandled rejection", reason);
	void shutdown("unhandled rejection", 1);
});

const results = await Promise.all(
	adapters.map(async (adapter) => {
		try {
			await adapter.registerCommands();
			if (shuttingDown) return false;
			await adapter.start();
			logger.info(`[${adapter.name}] adapter started`);
			return true;
		} catch (error) {
			logger.error(`[${adapter.name}] startup failed`, error);
			return false;
		}
	}),
);

if (!results.some(Boolean)) await shutdown("no platform started", 1);
