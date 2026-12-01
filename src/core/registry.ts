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
		for (const definition of definitions) {
			this.byName.set(definition.name.toLowerCase(), definition);
			for (const alias of definition.aliases ?? []) {
				this.byAlias.set(alias.toLowerCase(), definition.name.toLowerCase());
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
			return {
				embeds: [
					errorEmbed(
						`That command does not exist. Try \`${usageFor(ctx, "help")}\` to see what this bear can do.`,
					),
				],
			};
		}

		try {
			const options = { ...ctx.options };
			for (const option of definition.options ?? []) {
				const value = options[option.name] ?? option.default;
				options[option.name] = value;
				if (value === undefined) {
					if (option.required) return { embeds: [errorEmbed(`Missing \`${option.name}\`.`)] };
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
						return { embeds: [errorEmbed(`Invalid \`${option.name}\`: ${option.description}`)] };
					}
				} else if (
					(option.type === "boolean" && typeof value !== "boolean") ||
					(option.type === "string" && (typeof value !== "string" || !value.trim())) ||
					(option.type === "user" && (typeof value !== "string" || !/^\d{1,20}$/.test(value))) ||
					(option.choices && !option.choices.some((choice) => choice.value === value))
				) {
					return { embeds: [errorEmbed(`Invalid \`${option.name}\`: ${option.description}`)] };
				}
			}
			return await definition.run({ ...ctx, options });
		} catch (error) {
			if (error instanceof EconomyError) return { embeds: [errorEmbed(error.message)] };
			this.logger?.error(`[${ctx.platform}] ${definition.name} failed`, error);
			return {
				embeds: [errorEmbed("The command could not be completed.")],
			};
		}
	}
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

import { EconomyError } from "./economy/economy.ts";
import type { Logger } from "./logger.ts";
