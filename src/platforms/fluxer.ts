import { Client, EmbedBuilder, Events, type Message, parsePrefixCommand } from "@fluxerjs/core";
import type { FluxerConfig } from "../config.ts";
import type { Logger } from "../core/logger.ts";
import type { CommandRegistry } from "../core/registry.ts";
import { COLORS, FOOTER_TEXT } from "../core/theme.ts";
import type { BotEmbed, CommandContext, CommandDefinition, OptionValue } from "../core/types.ts";
import { applyEmbed } from "./embed.ts";
import type { PlatformAdapter } from "./types.ts";

/** Names that can be used in front of a command, e.g. `!bear hunt`. */
const NAMESPACES = new Set(["bear", "bearbot", "b"]);

/**
 * Fluxer adapter.
 *
 * Fluxer does not expose interaction (slash command) endpoints yet, so the
 * same command registry is exposed through Fluxer's prefix command syntax:
 * `!bear hunt` or `!hunt`. When Fluxer ships interactions, only this
 * adapter has to change.
 */
export class FluxerAdapter implements PlatformAdapter {
	readonly name = "fluxer" as const;

	private client?: Client;

	constructor(
		private readonly config: FluxerConfig,
		private readonly registry: CommandRegistry,
		private readonly logger: Logger,
	) {}

	/** Fluxer has no application command registration. */
	async registerCommands(): Promise<void> {
		const names = this.registry
			.list()
			.map((definition) => `${this.config.prefix}bear ${definition.name}`)
			.join(", ");
		this.logger.info(`prefix commands ready: ${names}`);
	}

	async start(): Promise<void> {
		const token = this.config.token;
		if (!token) return;

		// A full discovery document is needed for self-hosted instances: a
		// partial override would keep the hosted gateway and media endpoints.
		const client = this.config.apiUrl
			? await Client.fromDiscovery(this.config.apiUrl)
			: new Client();
		this.client = client;

		client.on(Events.Ready, () => {
			this.logger.info(`logged in as ${client.user?.username ?? "bot"}`);
		});

		client.on(Events.MessageCreate, (message) => {
			void this.handleMessage(message).catch((error) => {
				this.logger.error("[fluxer] could not respond to message", error);
			});
		});

		client.on(Events.Error, (error) => {
			this.logger.error("client error:", error);
		});

		await client.login(token);
	}

	async stop(): Promise<void> {
		await this.client?.destroy();
		this.client = undefined;
	}

	private async handleMessage(message: Message): Promise<void> {
		await dispatchMessage(message, this.registry, this.config, this.logger);
	}
}

/** The part of a Fluxer message the dispatcher needs (also easy to fake in tests). */
export interface MessageLike {
	content: string;
	channelId: string;
	guildId: string | null;
	author: { id: string; bot: boolean; username: string; globalName: string | null };
	member: { displayName: string } | null;
	reply(payload: Parameters<Message["reply"]>[0]): Promise<unknown>;
}

/** Parses, runs and answers a Fluxer message. */
export async function dispatchMessage(
	message: MessageLike,
	registry: CommandRegistry,
	config: Pick<FluxerConfig, "prefix">,
	logger: Logger,
): Promise<void> {
	if (message.author.bot) return;
	if (!message.content) return;

	const parsed = parseInvocation(message.content, config.prefix);
	if (!parsed) return;

	const { name, args, namespaceOnly } = parsed;

	if (namespaceOnly) {
		await replyTo(
			message,
			{
				embeds: [
					{
						title: "🐻 bear-bot",
						description: `Say \`${config.prefix}bear help\` to see every command.`,
						color: COLORS.primary,
						footer: { text: FOOTER_TEXT },
					},
				],
			},
			logger,
		);
		return;
	}

	const definition = registry.get(name);
	if (!definition) {
		await replyTo(
			message,
			{
				embeds: [
					{
						title: "🐻 Unknown command",
						description: `There is no \`${name}\` command. Try \`${config.prefix}bear help\`.`,
						color: COLORS.error,
						footer: { text: FOOTER_TEXT },
					},
				],
			},
			logger,
		);
		return;
	}

	const options = parseOptions(args, definition);
	if (!options) {
		await replyTo(
			message,
			`Too many arguments. Try \`${config.prefix}bear help ${definition.name}\`.`,
			logger,
		);
		return;
	}

	const ctx: CommandContext = {
		platform: "fluxer",
		prefix: config.prefix,
		command: definition.name,
		user: {
			id: message.author.id,
			name: message.member?.displayName ?? message.author.globalName ?? message.author.username,
		},
		guildId: message.guildId ?? undefined,
		channelId: message.channelId,
		options,
	};

	try {
		const response = await registry.run(ctx);
		await replyTo(
			message,
			{
				content: response.content,
				embeds: (response.embeds ?? []).map(toFluxerEmbed),
			},
			logger,
		);
	} catch (error) {
		logger.error("command failed:", error);
		await replyTo(
			message,
			{
				embeds: [
					{
						title: "🐻 Bear trouble",
						description: "The bear stumbled and the command failed.",
						color: COLORS.error,
						footer: { text: FOOTER_TEXT },
					},
				],
			},
			logger,
		);
	}
}

/** Replies without pinging anyone, logging (instead of throwing) on failure. */
async function replyTo(
	message: MessageLike,
	payload: Parameters<Message["reply"]>[0],
	logger: Logger,
): Promise<void> {
	try {
		await message.reply(
			typeof payload === "string"
				? { content: payload, allowedMentions: { parse: [], repliedUser: false } }
				: { ...payload, allowedMentions: { parse: [], repliedUser: false } },
		);
	} catch (error) {
		logger.error("failed to reply:", error);
	}
}

/**
 * Parses a prefix message into a command name and its arguments.
 *
 * `!bear hunt` and `!hunt` both resolve to the `hunt` command.
 */
export function parseInvocation(
	content: string,
	prefix: string,
): { name: string; args: string[]; namespaceOnly: boolean } | null {
	const parsed = parsePrefixCommand(content, prefix);
	if (!parsed) return null;

	let { command, args } = parsed;

	if (NAMESPACES.has(command)) {
		const [first, ...rest] = args;
		if (first === undefined) {
			return { name: command, args: [], namespaceOnly: true };
		}
		command = first;
		args = rest;
	}

	return { name: command, args, namespaceOnly: false };
}

/**
 * Maps positional prefix arguments onto the command options. Options are
 * consumed in the order they are declared.
 */
export function parseOptions(
	args: string[],
	definition: CommandDefinition,
): Record<string, OptionValue | undefined> | null {
	const values: Record<string, OptionValue | undefined> = {};
	const options = definition.options ?? [];
	let index = 0;

	// Continue accepting `give item amount user` alongside `give item user [amount]`.
	if (definition.name === "give" && args.length === 3) {
		const [item, amount, user] = args;
		const target = user === undefined ? undefined : extractUserId(user);
		const looksLikeId =
			user !== undefined && target !== undefined && (user.startsWith("<@") || user.length >= 15);
		if (item && amount && user && /^\d+$/.test(amount) && looksLikeId) {
			args = [item, user, amount];
		}
	}

	for (const option of options) {
		switch (option.type) {
			case "string": {
				if (option.rest) {
					const rest = args.slice(index).join(" ");
					index = args.length;
					if (rest.length > 0) values[option.name] = rest;
					break;
				}
				const raw = args[index];
				index += 1;
				if (raw !== undefined) values[option.name] = raw;
				break;
			}
			case "user": {
				const raw = args[index];
				index += 1;
				// Keep unparseable input as-is so the registry reports it.
				values[option.name] = extractUserId(raw) ?? raw;
				break;
			}
			case "integer":
			case "number": {
				const raw = args[index];
				index += 1;
				if (raw !== undefined) {
					const pattern = option.type === "integer" ? /^-?\d+$/ : /^-?\d+(\.\d+)?$/;
					values[option.name] = pattern.test(raw) ? Number(raw) : raw;
				}
				break;
			}
			case "boolean": {
				const raw = args[index]?.toLowerCase();
				if (raw === "true" || raw === "yes" || raw === "1") {
					values[option.name] = true;
					index += 1;
				} else if (raw === "false" || raw === "no" || raw === "0") {
					values[option.name] = false;
					index += 1;
				} else if (raw !== undefined) {
					values[option.name] = raw;
					index += 1;
				}
				break;
			}
		}
	}

	return index < args.length ? null : values;
}

/** Extracts a user id from `<@123>`, `<@!123>` or a raw id. */
export function extractUserId(raw: string | undefined): string | undefined {
	if (!raw) return undefined;
	const mention = raw.match(/^<@!?(\d+)>$/);
	if (mention?.[1]) return mention[1];
	if (/^\d{1,20}$/.test(raw)) return raw;
	return undefined;
}

/** Converts a shared embed into a Fluxer embed. */
export function toFluxerEmbed(embed: BotEmbed): EmbedBuilder {
	const builder = new EmbedBuilder();
	applyEmbed(builder, embed, (fields) => builder.setFields(...fields));
	return builder;
}
