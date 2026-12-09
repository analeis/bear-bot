import type { CommandDeps } from "../../deps.ts";
import { formatDuration, usageFor } from "../../theme.ts";
import type { CommandDefinition } from "../../types.ts";
import { accountFor, card, currencyLabel, scopeFor, stackLabel } from "./display.ts";

export function createDenCommands({ economy }: CommandDeps): CommandDefinition[] {
	return [
		{
			name: "den",
			group: "economy",
			description: "See your stamina, currencies, and activity cooldowns.",
			async run(ctx) {
				const account = accountFor(ctx);
				const den = economy.den(account);
				const furnishings = economy
					.inventory(account)
					.filter(({ item }) => item === "woven_mat" || item === "amber_lantern");
				const status = (wait: number) => (wait > 0 ? formatDuration(wait) : "Ready");
				return card(
					"🐻 Your den",
					[
						`${den.stamina}/${economy.staminaMax} stamina · ${den.hunts} completed hunts`,
						`${currencyLabel("gold", den.gold)} · ${currencyLabel("amber", den.amber)}`,
						economy.encounter(account)
							? `A human encounter is available: \`${usageFor(ctx, "encounter")}\`.`
							: "No active human encounter.",
					].join("\n"),
					[
						{ name: "Hunt", value: status(den.cooldowns.hunt), inline: true },
						{ name: "Forage", value: status(den.cooldowns.forage), inline: true },
						{ name: "Daily supplies", value: status(den.cooldowns.daily), inline: true },
						...(furnishings.length > 0
							? [{ name: "Furnishings", value: furnishings.map(stackLabel).join("\n") }]
							: []),
					],
				);
			},
		},
		{
			name: "profile",
			group: "economy",
			description: "Show a bear's den, currencies and inventory.",
			options: [
				{
					name: "user",
					description: "Bear to inspect (default: you).",
					type: "user",
					required: false,
				},
			],
			async run(ctx) {
				const target = typeof ctx.options.user === "string" ? ctx.options.user : ctx.user.id;
				const account = { scope: scopeFor(ctx), userId: target };
				const den = economy.den(account);
				const items = economy.inventory(account);
				return card(
					target === ctx.user.id ? "🐻 Your profile" : "🐻 A bear's profile",
					[
						`<@${target}>`,
						`${den.stamina}/${economy.staminaMax} stamina · ${den.hunts} completed hunts`,
						`${currencyLabel("gold", den.gold)} · ${currencyLabel("amber", den.amber)}`,
						items.length > 0
							? items.map(stackLabel).join("\n")
							: "Empty paws. Try hunting or foraging.",
					].join("\n"),
				);
			},
		},
		{
			name: "leaderboard",
			group: "economy",
			description: "Rank bears by completed hunts.",
			aliases: ["top"],
			options: [
				{
					name: "limit",
					description: "Number of bears to show.",
					type: "integer",
					min: 1,
					max: 25,
					default: 10,
				},
			],
			async run(ctx) {
				const rows = economy.leaderboard(scopeFor(ctx), Number(ctx.options.limit));
				return card(
					"🏆 Most completed hunts",
					rows.map((row, index) => `${index + 1}. <@${row.user_id}> — ${row.hunts}`).join("\n") ||
						"Nobody has completed a hunt yet.",
				);
			},
		},
	];
}
