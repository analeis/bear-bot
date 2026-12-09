import { EconomyError } from "./economy/economy.ts";
import type { Logger } from "./logger.ts";
import { COLORS, FOOTER_TEXT, usageFor } from "./theme.ts";
import type { BotEmbed, CommandContext, CommandDefinition, CommandResponse } from "./types.ts";

/** Registry of every command bear-bot exposes, shared by all platforms. */
export class CommandRegistry {
	private readonly byName = new Map<string, CommandDefinition>();
	private readonly byAlias = new Map<string, string>();

	constructor(
		definitions: readonly CommandDefinition[] = [],
		private readonly logger?: Logger,
	) {
		this.register(definitions);
	}

	register(definitions: readonly CommandDefinition[]): this {
		// Validate first so a collision cannot leave the registry half updated.
		const names = new Set(this.byName.keys());
		const aliases = new Set(this.byAlias.keys());
		for (const definition of definitions) {
			const name = definition.name.toLowerCase();
			if (names.has(name) || aliases.has(name)) {
				throw new Error(`Duplicate command name: ${definition.name}`);
			}
			names.add(name);
			for (const alias of definition.aliases ?? []) {
				const key = alias.toLowerCase();
				if (key === name || names.has(key) || aliases.has(key)) {
					throw new Error(`Duplicate command alias: ${alias}`);
				}
				aliases.add(key);
			}
		}

		for (const definition of definitions) {
			const name = definition.name.toLowerCase();
			this.byName.set(name, definition);
			for (const alias of definition.aliases ?? []) {
				this.byAlias.set(alias.toLowerCase(), name);
			}
		}
		return this;
	}

	/** Looks a command up by name or alias. */
	get(name: string): CommandDefinition | undefined {
		const key = name.toLowerCase();
		const direct = this.byName.get(key);
		if (direct) return direct;
		const aliased = this.byAlias.get(key);
		return aliased ? this.byName.get(aliased) : undefined;
	}

	/** All registered commands, in registration order. */
	list(): CommandDefinition[] {
		return [...this.byName.values()];
	}

	/** Runs a command, turning failures into friendly error embeds. */
	async run(ctx: CommandContext): Promise<CommandResponse> {
		const definition = this.get(ctx.command);
		if (!definition) {
			return fail(
				`That command does not exist. Try \`${usageFor(ctx, "help")}\` to see what this bear can do.`,
			);
		}

		try {
			const options = { ...ctx.options };
			for (const option of definition.options ?? []) {
				const value = options[option.name] ?? option.default;
				options[option.name] = value;
				if (value === undefined) {
					if (option.required) return fail(`Missing \`${option.name}\`.`);
					continue;
				}
				if (option.type === "integer" || option.type === "number") {
					if (
						typeof value !== "number" ||
						!Number.isFinite(value) ||
						(option.type === "integer" && !Number.isSafeInteger(value)) ||
						value < (option.min ?? -Infinity) ||
						value > (option.max ?? Infinity)
					) {
						return fail(`Invalid \`${option.name}\`: ${option.description}`);
					}
				} else if (
					(option.type === "boolean" && typeof value !== "boolean") ||
					(option.type === "string" && (typeof value !== "string" || !value.trim())) ||
					(option.type === "user" && (typeof value !== "string" || !/^\d{1,20}$/.test(value))) ||
					(option.choices && !option.choices.some((choice) => choice.value === value))
				) {
					return fail(`Invalid \`${option.name}\`: ${option.description}`);
				}
			}
			return await definition.run({ ...ctx, options });
		} catch (error) {
			if (error instanceof EconomyError) return fail(error.message);
			this.logger?.error(`[${ctx.platform}] ${definition.name} failed`, error);
			return fail("The command could not be completed.");
		}
	}
}

/** Error response. Private on platforms that support ephemeral replies. */
function fail(description: string): CommandResponse {
	return { embeds: [errorEmbed(description)], ephemeral: true };
}

/** Standard error embed. */
export function errorEmbed(description: string): BotEmbed {
	return {
		title: "🐻 Bear trouble",
		description,
		color: COLORS.error,
		footer: { text: FOOTER_TEXT },
	};
}
