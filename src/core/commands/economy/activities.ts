import type { CommandDeps } from "../../deps.ts";
import { ENCOUNTERS } from "../../economy/encounters.ts";
import type { Activity } from "../../economy/loot.ts";
import { formatDuration, usageFor } from "../../theme.ts";
import type { CommandDefinition } from "../../types.ts";
import { accountFor, card, stackLabel } from "./display.ts";

const COPY = {
	hunt: ["Hunt for fish and other game.", "🐟 Hunt complete"],
	forage: ["Gather food in the woods.", "🫐 Forage complete"],
	daily: ["Collect your daily woodland supplies.", "🍯 Daily supplies"],
} satisfies Record<Activity, [string, string]>;

export function createActivityCommands({ economy }: CommandDeps): CommandDefinition[] {
	return (Object.keys(COPY) as Activity[]).map((name) => {
		const [description, title] = COPY[name];
		return {
			name,
			description,
			group: "economy",
			async run(ctx) {
				const result = economy.activity(accountFor(ctx), name);
				if (result.kind === "cooldown") {
					return card("🐾 Come back later", `Ready in ${formatDuration(result.wait)}.`);
				}
				const found = result.loot.map(stackLabel).join("\n");
				const encounter = result.encounter;
				const event = encounter && ENCOUNTERS[encounter.kind];
				return card(title, found, [
					{ name: "Stamina", value: `${result.stamina}/${economy.staminaMax}` },
					...(event
						? [
								{
									name: event.title,
									value: `${event.story} Use \`${usageFor(ctx, "encounter")}\` to see the offer.`,
								},
							]
						: []),
				]);
			},
		};
	});
}
