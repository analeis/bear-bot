import type { CommandDeps } from "../deps.ts";
import type { CommandDefinition } from "../types.ts";
import { createActivityCommands } from "./economy/activities.ts";
import { createDenCommands } from "./economy/den.ts";
import { createEncounterCommand } from "./economy/encounter.ts";
import { createInventoryCommands } from "./economy/inventory.ts";
import { createShopCommands } from "./economy/shop.ts";
import { createFunCommands } from "./fun.ts";
import { createGifCommand } from "./gif.ts";
import { createHelpCommand } from "./help.ts";

/**
 * Builds the full command list. The same definitions power Discord slash
 * commands and Fluxer prefix commands.
 */
export function createCommands(deps: CommandDeps): CommandDefinition[] {
	return [
		...createFunCommands(deps),
		createGifCommand(deps),
		createHelpCommand(deps),
		...createDenCommands(deps),
		...createActivityCommands(deps),
		...createInventoryCommands(deps),
		...createShopCommands(deps),
		createEncounterCommand(deps),
	];
}
