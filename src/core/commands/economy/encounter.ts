import type { CommandDeps } from "../../deps.ts";
import { EconomyError } from "../../economy/economy.ts";
import { ENCOUNTERS } from "../../economy/encounters.ts";
import { usageFor } from "../../theme.ts";
import type { CommandDefinition } from "../../types.ts";
import { accountFor, card, currencyLabel } from "./display.ts";

export function createEncounterCommand({ economy }: CommandDeps): CommandDefinition {
	return {
		name: "encounter",
		group: "economy",
		description: "View, accept, or leave your current human encounter.",
		options: [
			{
				name: "choice",
				description: "Leave blank to see your encounter.",
				type: "string",
				choices: [
					{ name: "Accept", value: "accept" },
					{ name: "Leave", value: "leave" },
				],
			},
			{ name: "id", description: "Encounter number shown in the offer.", type: "integer", min: 1 },
		],
		async run(ctx) {
			const account = accountFor(ctx);
			const { choice, id } = ctx.options;
			if (choice === "accept" || choice === "leave") {
				if (typeof id !== "number")
					throw new EconomyError("Include the encounter number shown in the offer.");
				const event = economy.resolveEncounter(account, id, choice);
				return choice === "leave"
					? card("🐾 Back to the woods", "You left the encounter.")
					: card(
							"🤝 Encounter complete",
							`You earned ${currencyLabel(event.currency, event.reward)}.`,
						);
			}
			if (id !== undefined)
				throw new EconomyError("Choose accept or leave to use an encounter number.");

			const open = economy.encounter(account);
			const event = open && ENCOUNTERS[open.kind];
			if (!open || !event)
				return card(
					"🐾 Quiet trails",
					"Human encounters sometimes appear after hunting or foraging.",
				);
			const command = usageFor(ctx, "encounter");
			const syntax =
				ctx.platform === "discord" ? `choice:accept id:${open.id}` : `accept ${open.id}`;
			return card(
				`🤝 ${event.title}`,
				[
					event.story,
					`${event.action}${event.stamina ? ` Costs ${event.stamina} stamina.` : ""}`,
					`Reward: **${currencyLabel(event.currency, event.reward)}**`,
					`Expires <t:${Math.floor(open.expires_at / 1000)}:R>.`,
					`Use \`${command} ${syntax}\` to accept. Use \`leave\` in place of \`accept\` to walk away.`,
				].join("\n"),
			);
		},
	};
}
