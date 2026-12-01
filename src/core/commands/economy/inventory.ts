import type { CommandDeps } from "../../deps.ts";
import { ITEM_IDS, ITEMS, type ItemId, MAX_AMOUNT } from "../../economy/items.ts";
import { usageFor } from "../../theme.ts";
import type { CommandDefinition, CommandOption } from "../../types.ts";
import { accountFor, card, stackLabel } from "./display.ts";

const itemOption: CommandOption = {
	name: "item",
	description: "Item from your inventory.",
	type: "string",
	required: true,
	choices: ITEM_IDS.map((value) => ({ name: ITEMS[value].name, value })),
};

export const amountOption: CommandOption = {
	name: "amount",
	description: "Quantity (default: 1).",
	type: "integer",
	min: 1,
	max: MAX_AMOUNT,
	default: 1,
};

export function createInventoryCommands({ economy }: CommandDeps): CommandDefinition[] {
	return [
		{
			name: "inventory",
			group: "economy",
			description: "See your resources and collectibles.",
			aliases: ["inv", "bag"],
			async run(ctx) {
				const items = economy.inventory(accountFor(ctx));
				return card(
					"🎒 Your inventory",
					items.map((stack) => `${stackLabel(stack)} (\`${stack.item}\`)`).join("\n") ||
						`Your paws are empty. Try \`${usageFor(ctx, "forage")}\`.`,
				);
			},
		},
		{
			name: "eat",
			group: "economy",
			description: "Eat something from your inventory to restore stamina.",
			options: [
				{
					...itemOption,
					choices: itemOption.choices?.filter(({ value }) => ITEMS[value as ItemId].stamina > 0),
				},
			],
			async run(ctx) {
				const item = ctx.options.item as ItemId;
				const recovered = economy.eat(accountFor(ctx), item);
				return card(
					"🍴 Snack time",
					`You ate ${stackLabel({ item, qty: 1 })} and restored ${recovered} stamina.`,
				);
			},
		},
		{
			name: "give",
			group: "economy",
			description: "Give an inventory item to another bear.",
			options: [
				itemOption,
				{ name: "user", description: "The bear receiving the gift.", type: "user", required: true },
				amountOption,
			],
			async run(ctx) {
				const user = String(ctx.options.user);
				const stack = { item: ctx.options.item as ItemId, qty: Number(ctx.options.amount) };
				economy.give(accountFor(ctx), user, stack);
				return card("🎁 Gift delivered", `You gave ${stackLabel(stack)} to <@${user}>.`);
			},
		},
	];
}
