import type { Account } from "../../economy/economy.ts";
import { CURRENCY_NAMES, type Currency, ITEMS, type Stack } from "../../economy/items.ts";
import { COLORS, FOOTER_TEXT } from "../../theme.ts";
import type { BotEmbed, CommandContext, CommandResponse } from "../../types.ts";

export function scopeFor(ctx: CommandContext): string {
	return `${ctx.platform}:${ctx.guildId ?? "dm"}`;
}

export function accountFor(ctx: CommandContext): Account {
	return { scope: scopeFor(ctx), userId: ctx.user.id };
}

export function stackLabel({ item, qty }: Stack): string {
	return `${ITEMS[item].emoji} ${qty} × ${ITEMS[item].name}`;
}

export function currencyLabel(currency: Currency, qty: number): string {
	return `${qty.toLocaleString("en-US")} ${CURRENCY_NAMES[currency]}`;
}

export function card(
	title: string,
	description: string,
	fields?: BotEmbed["fields"],
): CommandResponse {
	return {
		embeds: [{ title, description, fields, color: COLORS.primary, footer: { text: FOOTER_TEXT } }],
	};
}
