import type { ItemId, Stack } from "./items.ts";

export const ACTIVITIES = {
	hunt: { stamina: 25, cooldown: 5 * 60_000 },
	forage: { stamina: 10, cooldown: 10 * 60_000 },
	daily: { stamina: 0, cooldown: 24 * 60 * 60_000 },
};

export type Activity = keyof typeof ACTIVITIES;

const POOLS: Record<Exclude<Activity, "daily">, readonly (readonly [ItemId, number])[]> = {
	hunt: [
		["trout", 56],
		["salmon", 30],
		["venison", 13],
		["golden_fish", 1],
	],
	forage: [
		["berries", 36],
		["acorn", 34],
		["mushrooms", 20],
		["honey", 9],
		["honeycomb", 1],
	],
};

export function gather(activity: Activity, random: () => number): Stack[] {
	if (activity === "daily")
		return [
			{ item: "berries", qty: 3 },
			{ item: "honey", qty: 1 },
		];

	const pool = POOLS[activity];
	// A custom RNG may return exactly 1, which would otherwise fall off the
	// end of the weighted table.
	const unit = Math.min(0.999_999, Math.max(0, random()));
	let roll = unit * 100;
	for (const [item, weight] of pool) {
		roll -= weight;
		if (roll < 0) {
			const qty = weight === 1 ? 1 : 1 + Math.floor(random() * 3);
			return [{ item, qty }];
		}
	}
	const last = pool[pool.length - 1];
	return last ? [{ item: last[0], qty: 1 }] : [];
}
