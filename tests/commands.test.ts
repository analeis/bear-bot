import { describe, expect, test } from "bun:test";
import { MessageFlags } from "discord.js";
import { GifService } from "../src/core/gif/service.ts";
import { createLogger } from "../src/core/logger.ts";
import { CommandRegistry } from "../src/core/registry.ts";
import type { CommandDefinition } from "../src/core/types.ts";
import {
	readOptions,
	toDiscordCommand,
	toDiscordEmbed,
	toDiscordReply,
} from "../src/platforms/discord.ts";
import {
	dispatchMessage,
	extractUserId,
	type MessageLike,
	parseInvocation,
	parseOptions,
	toFluxerEmbed,
} from "../src/platforms/fluxer.ts";
import { createHarness, describeResponse, run } from "./helpers.ts";

describe("command registry", () => {
	test("every command has a name, description and group", () => {
		const { registry } = createHarness();
		for (const definition of registry.list()) {
			expect(definition.name.length).toBeGreaterThan(0);
			expect(definition.description.length).toBeGreaterThan(0);
			expect(["fun", "economy"]).toContain(definition.group);
		}
	});

	test("duplicate commands and aliases are rejected", () => {
		const definition: CommandDefinition = {
			name: "dup",
			description: "A duplicate.",
			group: "fun",
			run: async () => ({}),
		};
		expect(() => new CommandRegistry([definition, definition])).toThrow("Duplicate command name");
		expect(
			() => new CommandRegistry([definition, { ...definition, name: "other", aliases: ["dup"] }]),
		).toThrow("Duplicate command alias");
	});

	test("unknown commands produce an error embed", async () => {
		const { registry } = createHarness();
		const response = await run(registry, "nope");
		expect(describeResponse(response)).toContain("does not exist");
	});

	test("aliases resolve to the same command", async () => {
		const { registry } = createHarness();
		expect(registry.get("inv")?.name).toBe("inventory");
	});

	test("the help command lists the commands", async () => {
		const { registry } = createHarness();
		const response = await run(registry, "help");
		const text = describeResponse(response);
		expect(text).toContain("/hunt");
		expect(text).toContain("/fact");
	});

	test("the help command adapts to the platform", async () => {
		const { registry } = createHarness();
		const response = await run(registry, "help", {}, { platform: "fluxer", prefix: "?" });
		expect(describeResponse(response)).toContain("?bear hunt");
	});

	test("the help output fits the discord embed limits", async () => {
		const { registry } = createHarness();
		const fields = (await run(registry, "help")).embeds?.[0]?.fields ?? [];
		expect(fields.length).toBeGreaterThan(0);
		for (const field of fields) {
			expect(field.name.length).toBeLessThanOrEqual(256);
			expect(field.value.length).toBeLessThanOrEqual(1024);
		}
	});

	test("the help command describes a single command", async () => {
		const { registry } = createHarness();
		const response = await run(registry, "help", { command: "give" });
		const text = describeResponse(response);
		expect(text).toContain("/give");
		expect(text).toContain("`user` (user, required)");
	});

	test("ping reports the gateway latency when available", async () => {
		const { registry } = createHarness();
		expect(describeResponse(await run(registry, "ping"))).toContain("Pong");
		expect(describeResponse(await run(registry, "ping", {}, { latencyMs: 42 }))).toContain("42 ms");
	});

	test("profile shows the requested bear", async () => {
		const { registry } = createHarness();
		const text = describeResponse(await run(registry, "profile", { user: "123456789" }));
		expect(text).toContain("<@123456789>");
		expect(text).toContain("Empty paws");
	});

	test("the gif command reports a miss and shows a hit", async () => {
		const miss = await run(createHarness().registry, "gif", { query: "bear" });
		expect(describeResponse(miss)).toContain("No luck");

		const gif = new GifService({
			klipyAppKey: "test",
			fetchImpl: async () =>
				Response.json({
					data: {
						data: [
							{
								title: "Dancing bear",
								file: { md: { gif: { url: "https://static.klipy.com/bear.gif" } } },
							},
						],
					},
				}),
		});
		const hit = await run(createHarness({}, gif).registry, "gif", { query: "bear" });
		const embed = hit.embeds?.[0];
		expect(embed?.title).toContain("Dancing bear");
		expect(embed?.image?.url).toBe("https://static.klipy.com/bear.gif");
	});

	test("the gif command is throttled per user", async () => {
		const { registry } = createHarness();
		await run(registry, "gif", {});
		expect(describeResponse(await run(registry, "gif", {}))).toContain("Slow down");
	});

	test("registry errors are ephemeral", async () => {
		const { registry } = createHarness();
		expect((await run(registry, "nope")).ephemeral).toBe(true);
		expect((await run(registry, "give", {})).ephemeral).toBe(true);
	});
});

describe("option validation", () => {
	test("required options, choices, bounds and defaults", async () => {
		const { db, registry } = createHarness();
		expect(describeResponse(await run(registry, "give", {}))).toContain("Missing `item`");
		expect(describeResponse(await run(registry, "trade", { offer: "dragon" }))).toContain(
			"Invalid `offer`",
		);
		expect(describeResponse(await run(registry, "leaderboard", { limit: 0 }))).toContain(
			"Invalid `limit`",
		);

		// The amount option falls back to its default of 1.
		db.exec(`INSERT INTO dens (scope, user_id, stamina, stamina_at)
			VALUES ('discord:guild-1', 'user-1', 100, 0)`);
		db.exec(`INSERT INTO resources (scope, user_id, item, qty)
			VALUES ('discord:guild-1', 'user-1', 'berries', 2)`);
		expect(
			describeResponse(await run(registry, "give", { item: "berries", user: "123456789" })),
		).toContain("1 × Wild Berries");
	});
});

describe("embed conversion", () => {
	const embed = {
		title: "Title",
		description: "Description",
		color: 0x8b5a2b,
		footer: { text: "Footer", iconUrl: "https://example.com/icon.png" },
		image: { url: "https://example.com/image.png" },
		fields: [{ name: "Field", value: "Value", inline: true }],
	};

	test("discord embeds keep every field", () => {
		const data = toDiscordEmbed(embed).toJSON();
		expect(data).toMatchObject({
			title: "Title",
			description: "Description",
			color: 0x8b5a2b,
			footer: { text: "Footer", icon_url: "https://example.com/icon.png" },
			image: { url: "https://example.com/image.png" },
			fields: [{ name: "Field", value: "Value", inline: true }],
		});
	});

	test("discord replies carry embeds and ephemerality", () => {
		const reply = toDiscordReply({
			content: "hello",
			embeds: [{ title: "T", color: 1 }],
			ephemeral: true,
		});
		expect(reply.content).toBe("hello");
		expect(reply.embeds).toHaveLength(1);
		expect(reply.allowedMentions).toEqual({ parse: [] });
		expect(reply.flags).toBe(MessageFlags.Ephemeral);
	});

	test("fluxer embeds keep every field", () => {
		const data = toFluxerEmbed(embed).data;
		expect(data).toMatchObject({
			title: "Title",
			description: "Description",
			color: 0x8b5a2b,
			fields: [{ name: "Field", value: "Value", inline: true }],
		});
		expect(data.footer?.text).toBe("Footer");
		expect(data.image?.url).toBe("https://example.com/image.png");
	});
});

describe("discord command registration", () => {
	test("commands stay inside the discord limits", () => {
		const { registry } = createHarness();
		const namePattern = /^[-_\p{L}\p{N}]{1,32}$/u;

		expect(registry.list().length).toBeLessThanOrEqual(100);

		for (const definition of registry.list()) {
			expect(definition.name).toMatch(namePattern);
			expect(definition.description.length).toBeGreaterThan(0);
			expect(definition.description.length).toBeLessThanOrEqual(100);
			expect(definition.options?.length ?? 0).toBeLessThanOrEqual(25);

			for (const option of definition.options ?? []) {
				expect(option.name).toMatch(namePattern);
				expect(option.description.length).toBeGreaterThan(0);
				expect(option.description.length).toBeLessThanOrEqual(100);
			}
		}
	});

	test("interaction options are normalised", () => {
		const reader = {
			getString: (name: string) => (name === "query" ? "bear" : null),
			getInteger: () => 3,
			getNumber: () => 1.5,
			getBoolean: () => true,
			getUser: () => ({ id: "123456789" }),
		};
		expect(
			readOptions(reader, [
				{ name: "query", type: "string" },
				{ name: "amount", type: "integer" },
				{ name: "ratio", type: "number" },
				{ name: "loud", type: "boolean" },
				{ name: "user", type: "user" },
				{ name: "missing", type: "string" },
			]),
		).toEqual({
			query: "bear",
			amount: 3,
			ratio: 1.5,
			loud: true,
			user: "123456789",
			missing: undefined,
		});
	});

	test("numeric and boolean options are converted", () => {
		const definition: CommandDefinition = {
			name: "types",
			description: "Option types.",
			group: "fun",
			options: [
				{ name: "ratio", description: "A number.", type: "number" },
				{ name: "loud", description: "A boolean.", type: "boolean" },
			],
			run: async () => ({}),
		};
		expect(toDiscordCommand(definition).options.map(({ type }) => type)).toEqual([10, 5]);
		expect(parseOptions(["1.5", "yes"], definition)).toMatchObject({
			ratio: 1.5,
			loud: true,
		});
	});

	test("commands are converted to the discord shape", () => {
		const { registry } = createHarness();
		const give = registry.get("give");
		if (!give) throw new Error("give command is missing");
		expect(toDiscordCommand(give).options.map(({ name, required }) => [name, required])).toEqual([
			["item", true],
			["user", true],
			["amount", false],
		]);
	});
});

describe("fluxer dispatch", () => {
	function fakeMessage(content: string, bot = false) {
		const replies: unknown[] = [];
		const message: MessageLike = {
			content,
			channelId: "channel-1",
			guildId: "guild-1",
			author: { id: "user-1", bot, username: "Tester", globalName: null },
			member: null,
			reply: async (payload) => {
				replies.push(payload);
				return {};
			},
		};
		return { message, replies };
	}

	const embedTitle = (payload: unknown) => {
		const embed = (payload as { embeds?: { data?: { title?: string }; title?: string }[] })
			.embeds?.[0];
		return embed?.data?.title ?? embed?.title;
	};

	test("a message is parsed, dispatched and answered", async () => {
		const { registry } = createHarness();
		const { message, replies } = fakeMessage("!bear fact");
		await dispatchMessage(message, registry, { prefix: "!" }, createLogger("error"));
		expect(replies).toHaveLength(1);
		expect(embedTitle(replies[0])).toContain("Bear fact");
	});

	test("the bare namespace and too many arguments are handled", async () => {
		const { registry } = createHarness();
		const logger = createLogger("error");

		const bare = fakeMessage("!bear");
		await dispatchMessage(bare.message, registry, { prefix: "!" }, logger);
		expect(embedTitle(bare.replies[0])).toContain("bear-bot");

		const extra = fakeMessage("!bear den extra");
		await dispatchMessage(extra.message, registry, { prefix: "!" }, logger);
		expect((extra.replies[0] as { content?: string }).content).toContain("Too many arguments");
	});

	test("unknown commands and bot messages are handled", async () => {
		const { registry } = createHarness();
		const logger = createLogger("error");

		const unknown = fakeMessage("!bear nope");
		await dispatchMessage(unknown.message, registry, { prefix: "!" }, logger);
		expect(embedTitle(unknown.replies[0])).toContain("Unknown command");

		const fromBot = fakeMessage("!bear fact", true);
		await dispatchMessage(fromBot.message, registry, { prefix: "!" }, logger);
		expect(fromBot.replies).toHaveLength(0);
	});
});

describe("fluxer prefix parsing", () => {
	test("the namespace is optional", () => {
		expect(parseInvocation("!bear hunt", "!")).toEqual({
			name: "hunt",
			args: [],
			namespaceOnly: false,
		});
		expect(parseInvocation("!hunt", "!")).toEqual({
			name: "hunt",
			args: [],
			namespaceOnly: false,
		});
		expect(parseInvocation("!bear trade honey 2", "!")).toEqual({
			name: "trade",
			args: ["honey", "2"],
			namespaceOnly: false,
		});
	});

	test("the bare namespace is recognised", () => {
		expect(parseInvocation("!bear", "!")).toEqual({
			name: "bear",
			args: [],
			namespaceOnly: true,
		});
	});

	test("messages without the prefix are ignored", () => {
		expect(parseInvocation("hello there", "!")).toBeNull();
	});

	test("positional arguments map onto options", () => {
		const { registry } = createHarness();
		const give = registry.get("give");
		if (!give) throw new Error("give command is missing");
		expect(parseOptions(["salmon", "<@123456789>"], give)).toMatchObject({
			item: "salmon",
			user: "123456789",
		});
		expect(parseOptions(["salmon", "2", "<@123456789>"], give)).toMatchObject({
			item: "salmon",
			user: "123456789",
			amount: 2,
		});
		// The legacy amount-first order still works, with a mention or a snowflake.
		expect(parseOptions(["salmon", "2", "<@123456789>"], give)).toMatchObject({
			user: "123456789",
			amount: 2,
		});
		expect(parseOptions(["salmon", "2", "123456789012345678"], give)).toMatchObject({
			user: "123456789012345678",
			amount: 2,
		});
		// Unparseable input is kept so the registry can report it.
		expect(parseOptions(["salmon", "banana"], give)).toMatchObject({ user: "banana" });
	});

	test("free text options capture the rest of the line", () => {
		const { registry } = createHarness();
		const fortune = registry.get("fortune");
		if (!fortune) throw new Error("fortune command is missing");

		const options = parseOptions(["will", "it", "rain", "tomorrow"], fortune);
		expect(options?.question).toBe("will it rain tomorrow");
	});

	test("a prefix message runs the command end to end", async () => {
		const { registry } = createHarness();
		const overrides = { platform: "fluxer" as const };
		await run(registry, "daily", {}, overrides);
		const invocation = parseInvocation("!bear give honey <@123456789>", "!");
		if (!invocation) throw new Error("invocation was not parsed");

		const definition = registry.get(invocation.name);
		if (!definition) throw new Error("command was not found");

		const options = parseOptions(invocation.args, definition);
		if (!options) throw new Error("options were not parsed");
		const response = await run(registry, definition.name, options, overrides);

		expect(describeResponse(response)).toContain("Gift delivered");
	});

	test("a fractional limit is rejected before it reaches SQLite", async () => {
		const { registry } = createHarness();
		const definition = registry.get("leaderboard");
		if (!definition) throw new Error("leaderboard command is missing");
		const options = parseOptions(["1.5"], definition);
		if (!options) throw new Error("options were not parsed");
		expect(describeResponse(await run(registry, definition.name, options))).toContain(
			"Invalid `limit`",
		);
	});

	test("encounter decisions need both parts", async () => {
		const { registry } = createHarness();
		expect(describeResponse(await run(registry, "encounter", { choice: "accept" }))).toContain(
			"Include the encounter number",
		);
		expect(describeResponse(await run(registry, "encounter", { id: 7 }))).toContain(
			"Choose accept or leave",
		);
		expect(describeResponse(await run(registry, "encounter"))).toContain("Quiet trails");
	});

	test("user mentions are converted to ids", () => {
		expect(extractUserId("<@123456789>")).toBe("123456789");
		expect(extractUserId("<@!123456789>")).toBe("123456789");
		expect(extractUserId("123456789")).toBe("123456789");
		expect(extractUserId("not-an-id")).toBeUndefined();
	});
});
