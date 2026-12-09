import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Economy, type Encounter } from "../src/core/economy/economy.ts";
import { openDatabase } from "../src/db/index.ts";
import { createHarness, describeResponse, run } from "./helpers.ts";

const bear = { scope: "discord:guild-1", userId: "user-1" };

function game(encounterRoll = 0.9, quantityRoll = 0.5) {
	let now = 0;
	const rolls: number[] = [];
	const harness = createHarness({ now: () => now, random: () => rolls.shift() ?? 0.9 });
	const play = (command: string, options = {}) =>
		run(harness.registry, command, options).then(describeResponse);
	return {
		...harness,
		advance: (minutes: number) => {
			now += minutes * 60_000;
		},
		play,
		hunt() {
			rolls.push(0, quantityRoll);
			if (!harness.economy.encounter(bear)) rolls.push(encounterRoll);
			return play("hunt");
		},
	};
}

describe("woodland economy", () => {
	test("hunt, barter, and eat without minting currency", async () => {
		const { play, hunt, economy } = game();
		expect(await hunt()).toContain("2 × Trout");
		expect(economy.den(bear).stamina).toBe(75);
		expect(await play("trade", { offer: "honey" })).toContain("1 × Honey");
		expect(economy.inventory(bear)).toEqual([{ item: "honey", qty: 1 }]);
		expect(await play("eat", { item: "honey" })).toContain("restored 25 stamina");
		expect(economy.inventory(bear)).toEqual([]);
		expect(economy.den(bear)).toMatchObject({ stamina: 100, gold: 0, amber: 0, hunts: 1 });
	});

	test("daily rewards and cooldown work at timestamp zero", async () => {
		const { play, economy, advance } = game();
		expect(await play("daily")).toContain("Daily supplies");
		expect(await play("daily")).toContain("Come back later");
		expect(economy.inventory(bear)).toEqual([
			{ item: "berries", qty: 3 },
			{ item: "honey", qty: 1 },
		]);
		expect(economy.encounter(bear)).toBeNull();
		advance(24 * 60);
		expect(await play("daily")).toContain("Daily supplies");
	});

	test("cooldowns and stamina use the same clock", async () => {
		const { hunt, play, economy, advance } = game();
		await hunt();
		expect(economy.den(bear).cooldowns.hunt).toBe(5 * 60_000);
		expect(await play("hunt")).toContain("Ready in 5m");
		advance(5.5);
		expect(economy.den(bear).stamina).toBe(80);
		await hunt();
		advance(0.5);
		expect(economy.den(bear).stamina).toBe(56);
	});

	test("a failed inventory write rolls back the entire barter", async () => {
		const { db, hunt, play, economy } = game();
		await hunt();
		db.exec(`CREATE TRIGGER reject_honey BEFORE INSERT ON resources
			WHEN NEW.item = 'honey' BEGIN SELECT RAISE(ABORT, 'simulated failure'); END`);
		expect(await play("trade", { offer: "honey" })).toContain("could not be completed");
		expect(economy.inventory(bear)).toEqual([{ item: "trout", qty: 2 }]);
	});

	test("gifts move inventory and den/leaderboard are isolated per platform and guild", async () => {
		const { hunt, play, economy, registry } = game();
		await hunt();
		expect(await play("give", { item: "trout", user: "123456789", amount: 2 })).toContain(
			"Gift delivered",
		);
		expect(economy.inventory(bear)).toEqual([]);
		expect(economy.inventory({ ...bear, userId: "123456789" })).toEqual([
			{ item: "trout", qty: 2 },
		]);
		expect(await play("leaderboard")).toContain("<@user-1> — 1");
		for (const overrides of [{ platform: "fluxer" as const }, { guildId: "second-guild" }]) {
			expect(describeResponse(await run(registry, "leaderboard", {}, overrides))).toContain(
				"Nobody",
			);
		}
	});
});

describe("human encounters", () => {
	test("an encounter survives a restart and is not replaced by another outing", () => {
		const directory = mkdtempSync(join(tmpdir(), "bear-bot-test-"));
		const path = join(directory, "economy.db");
		try {
			const db = openDatabase(path);
			let active: Encounter | null;
			try {
				const economy = new Economy(db, { now: () => 0, random: () => 0 });
				economy.activity(bear, "hunt");
				active = economy.encounter(bear);
				expect(active?.kind).toBe("village");
			} finally {
				db.close();
			}

			const restarted = openDatabase(path);
			try {
				const economy = new Economy(restarted, { now: () => 60_000, random: () => 0.5 });
				economy.activity(bear, "forage");
				expect(economy.encounter(bear)).toEqual(active);
				expect(economy.encounter({ ...bear, userId: "someone-else" })).toBeNull();
				expect(economy.den(bear).amber).toBe(0);
			} finally {
				restarted.close();
			}
		} finally {
			rmSync(directory, { recursive: true });
		}
	});

	test("expired encounters can be pruned", async () => {
		const { economy, advance, hunt } = game(0.01);
		await hunt();
		expect(economy.encounter(bear)).not.toBeNull();
		advance(30);
		expect(economy.pruneExpired()).toBe(1);
		expect(economy.encounter(bear)).toBeNull();
		expect(economy.pruneExpired()).toBe(0);
	});

	test("acceptance rolls back the resource cost if crediting Gold fails", async () => {
		const { db, hunt, play, economy } = game(0.05);
		await hunt();
		const open = economy.encounter(bear);
		if (!open) throw new Error("Expected an encounter");
		db.exec(`CREATE TRIGGER reject_gold BEFORE UPDATE OF gold ON dens
			BEGIN SELECT RAISE(ABORT, 'simulated failure'); END`);
		expect(await play("encounter", { choice: "accept", id: open.id })).toContain(
			"could not be completed",
		);
		expect(economy.inventory(bear)).toEqual([{ item: "trout", qty: 2 }]);
		expect(economy.encounter(bear)).toEqual(open);
		expect(economy.den(bear).gold).toBe(0);
	});

	test("the beekeeper awards Gold only on acceptance and only once", async () => {
		const { hunt, play, economy } = game(0.05);
		expect(await hunt()).toContain("village beekeeper");
		const open = economy.encounter(bear);
		if (!open) throw new Error("Expected the beekeeper encounter");
		expect(economy.den(bear).gold).toBe(0);
		expect(await play("encounter")).toContain(`choice:accept id:${open.id}`);
		const options = { choice: "accept", id: open.id };
		expect(await play("encounter", options)).toContain("5 Gold");
		expect(await play("encounter", options)).toContain("no longer available");
		expect(economy.inventory(bear)).toEqual([]);
		expect(economy.den(bear)).toMatchObject({ gold: 5, amber: 0 });
		expect(await play("purchase", { offer: "jerky" })).toContain("Smoked Jerky");
		expect(economy.den(bear).gold).toBe(1);
	});

	test("a rare village encounter grants Amber; expired and stale decisions do nothing", async () => {
		const { hunt, play, advance, economy } = game(0.01);
		await hunt();
		const old = economy.encounter(bear);
		if (!old) throw new Error("Expected an encounter");
		advance(30);
		expect(await play("encounter", { choice: "accept", id: old.id })).toContain(
			"no longer available",
		);
		await hunt();
		const current = economy.encounter(bear);
		if (!current) throw new Error("Expected a new encounter");
		expect(await play("encounter", { choice: "accept", id: old.id })).toContain(
			"no longer available",
		);
		expect(await play("encounter", { choice: "accept", id: current.id })).toContain("1 Amber");
		expect(economy.den(bear)).toMatchObject({ gold: 0, amber: 1, stamina: 60 });
		expect(await play("purchase", { offer: "amber_lantern" })).toContain("need 2 Amber");
		advance(5);
		await hunt();
		const next = economy.encounter(bear);
		if (!next) throw new Error("Expected a second active encounter");
		await play("encounter", { choice: "accept", id: next.id });
		expect(await play("purchase", { offer: "amber_lantern" })).toContain("Amber Lantern");
		expect(await play("den")).toContain("Furnishings\n🏮 1 × Amber Lantern");
		expect(economy.den(bear).amber).toBe(0);
	});

	test("missing supplies keep the offer open; leaving pays nothing", async () => {
		const { hunt, play, economy } = game(0.05, 0.1);
		await hunt();
		const open = economy.encounter(bear);
		if (!open) throw new Error("Expected an encounter");
		expect(await play("encounter", { choice: "accept", id: open.id })).toContain("need 2 × Trout");
		expect(economy.encounter(bear)).toEqual(open);
		expect(await play("encounter", { choice: "leave", id: open.id })).toContain(
			"left the encounter",
		);
		expect(economy.encounter(bear)).toBeNull();
		expect(economy.den(bear)).toMatchObject({ gold: 0, amber: 0 });
		expect(economy.inventory(bear)).toEqual([{ item: "trout", qty: 1 }]);
	});
});
