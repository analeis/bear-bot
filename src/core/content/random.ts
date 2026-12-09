/** Picks a random entry from a non-empty list. */
export function pick<T>(items: readonly T[], rng: () => number = Math.random): T {
	if (items.length === 0) throw new Error("Cannot pick from an empty list");
	const index = Math.min(items.length - 1, Math.floor(Math.max(0, rng()) * items.length));
	return items[index] as T;
}
