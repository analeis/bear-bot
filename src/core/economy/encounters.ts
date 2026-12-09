import type { Currency, Stack } from "./items.ts";

export interface EncounterDefinition {
	title: string;
	story: string;
	action: string;
	cost?: Stack;
	stamina?: number;
	currency: Currency;
	reward: number;
}

export const ENCOUNTERS: Record<string, EncounterDefinition> = {
	beekeeper: {
		title: "The village beekeeper",
		story: "A beekeeper at the woodland market is looking for fish for supper.",
		action: "Trade two trout with the beekeeper.",
		cost: { item: "trout", qty: 2 },
		currency: "gold",
		reward: 5,
	},
	ranger: {
		title: "The ranger's lost pack",
		story: "A ranger at the trail station asks you to help carry a lost pack back from the river.",
		action: "Help the ranger carry the pack.",
		stamina: 10,
		currency: "gold",
		reward: 4,
	},
	village: {
		title: "A keepsake for the village",
		story: "A villager asks you to guide them to an old trail marker where they lost a keepsake.",
		action: "Guide the villager back to the trail marker.",
		stamina: 15,
		currency: "amber",
		reward: 1,
	},
};

export const ENCOUNTER_LIFETIME = 30 * 60_000;

export function rollEncounter(random: () => number): string | undefined {
	const roll = random();
	if (roll < 0.02) return "village";
	if (roll < 0.12) return "beekeeper";
	if (roll < 0.22) return "ranger";
	return undefined;
}
