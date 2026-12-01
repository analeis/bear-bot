export const ITEMS = {
	acorn: { name: "Acorn", emoji: "🌰", stamina: 5 },
	berries: { name: "Wild Berries", emoji: "🫐", stamina: 10 },
	mushrooms: { name: "Forest Mushrooms", emoji: "🍄", stamina: 15 },
	trout: { name: "Trout", emoji: "🐟", stamina: 15 },
	salmon: { name: "Salmon", emoji: "🐟", stamina: 20 },
	honey: { name: "Honey", emoji: "🍯", stamina: 35 },
	venison: { name: "Venison", emoji: "🥩", stamina: 45 },
	honeycomb: { name: "Honeycomb", emoji: "🍯", stamina: 50 },
	jerky: { name: "Smoked Jerky", emoji: "🍖", stamina: 60 },
	paw_charm: { name: "Carved Paw Charm", emoji: "🐾", stamina: 0 },
	golden_fish: { name: "Golden Fish", emoji: "🐠", stamina: 80 },
	woven_mat: { name: "Woven Den Mat", emoji: "🧺", stamina: 0 },
	amber_lantern: { name: "Amber Lantern", emoji: "🏮", stamina: 0 },
} as const;

export type ItemId = keyof typeof ITEMS;
export const ITEM_IDS = Object.keys(ITEMS) as ItemId[];
export const MAX_AMOUNT = 99;

export interface Stack {
	item: ItemId;
	qty: number;
}

export type Currency = "gold" | "amber";
export const CURRENCY_NAMES: Record<Currency, string> = { gold: "Gold", amber: "Amber" };

export const BARTER = {
	honey: { cost: { item: "trout", qty: 2 }, reward: { item: "honey", qty: 1 } },
	trout: { cost: { item: "berries", qty: 4 }, reward: { item: "trout", qty: 1 } },
	honeycomb: { cost: { item: "honey", qty: 2 }, reward: { item: "honeycomb", qty: 1 } },
	mushrooms: { cost: { item: "acorn", qty: 3 }, reward: { item: "mushrooms", qty: 2 } },
} satisfies Record<string, { cost: Stack; reward: Stack }>;

export const MARKET = {
	jerky: { currency: "gold", price: 4, reward: { item: "jerky", qty: 1 } },
	paw_charm: { currency: "gold", price: 8, reward: { item: "paw_charm", qty: 1 } },
	woven_mat: { currency: "gold", price: 12, reward: { item: "woven_mat", qty: 1 } },
	amber_lantern: { currency: "amber", price: 2, reward: { item: "amber_lantern", qty: 1 } },
} satisfies Record<string, { currency: Currency; price: number; reward: Stack }>;
