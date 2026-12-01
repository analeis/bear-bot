import type { CommandDeps } from "../../deps.ts";
import { BARTER, ITEMS, MARKET, type Stack } from "../../economy/items.ts";
import { usageFor } from "../../theme.ts";
import type { CommandDefinition } from "../../types.ts";
import { accountFor, card, currencyLabel, stackLabel } from "./display.ts";
import { amountOption } from "./inventory.ts";

const offerChoices = (offers: Record<string, { reward: Stack }>) =>
	Object.entries(offers).map(([value, offer]) => ({ name: ITEMS[offer.reward.item].name, value }));

export function createShopCommands({ economy }: CommandDeps): CommandDefinition[] {
	return [
		{
			name: "shop",
			group: "economy",
			description: "List woodland barter and human market offers.",
			async run(ctx) {
				return card(
					"🧺 Market offers",
					[
						`Exchange natural resources with \`${usageFor(ctx, "trade")}\`.`,
						`Spend Gold or Amber with \`${usageFor(ctx, "purchase")}\`.`,
					].join("\n"),
					[
						{
							name: "Woodland barter",
							value: Object.entries(BARTER)
								.map(
									([id, { cost, reward }]) =>
										`\`${id}\`: ${stackLabel(cost)} → ${stackLabel(reward)}`,
								)
								.join("\n"),
						},
						{
							name: "Human market",
							value: Object.entries(MARKET)
								.map(
									([id, { currency, price, reward }]) =>
										`\`${id}\`: ${currencyLabel(currency, price)} → ${stackLabel(reward)}`,
								)
								.join("\n"),
						},
					],
				);
			},
		},
		{
			name: "trade",
			group: "economy",
			description: "Exchange natural resources at the woodland market.",
			options: [
				{
					name: "offer",
					description: "Barter offer from the shop.",
					type: "string",
					required: true,
					choices: offerChoices(BARTER),
				},
				amountOption,
			],
			async run(ctx) {
				const received = economy.barter(
					accountFor(ctx),
					ctx.options.offer as keyof typeof BARTER,
					Number(ctx.options.amount),
				);
				return card("🐾 Trade complete", `You received ${stackLabel(received)}.`);
			},
		},
		{
			name: "purchase",
			group: "economy",
			description: "Spend Gold or Amber on a human market offer.",
			options: [
				{
					name: "offer",
					description: "Human market offer from the shop.",
					type: "string",
					required: true,
					choices: offerChoices(MARKET),
				},
			],
			async run(ctx) {
				const received = economy.buy(accountFor(ctx), ctx.options.offer as keyof typeof MARKET);
				return card("🧺 Purchase complete", `You received ${stackLabel(received)}.`);
			},
		},
	];
}
