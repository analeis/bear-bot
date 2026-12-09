import type { Database, SQLQueryBindings, Statement } from "bun:sqlite";
import {
	ENCOUNTER_LIFETIME,
	ENCOUNTERS,
	type EncounterDefinition,
	rollEncounter,
} from "./encounters.ts";
import {
	BARTER,
	CURRENCY_NAMES,
	ITEMS,
	type ItemId,
	MARKET,
	MAX_AMOUNT,
	type Stack,
} from "./items.ts";
import { ACTIVITIES, type Activity, gather } from "./loot.ts";

export interface Account {
	scope: string;
	userId: string;
}

interface DenRow {
	stamina: number;
	stamina_at: number;
	hunt_at: number | null;
	forage_at: number | null;
	daily_at: number | null;
	hunts: number;
	gold: number;
	amber: number;
}

export interface Encounter {
	id: number;
	kind: string;
	expiresAt: number;
}

/** A bear's den as shown to commands. */
export interface DenView {
	stamina: number;
	gold: number;
	amber: number;
	hunts: number;
	/** Milliseconds until each activity is available again. */
	cooldowns: Record<Activity, number>;
}

export interface LeaderboardEntry {
	userId: string;
	hunts: number;
}

export type ActivityResult =
	| { kind: "cooldown"; wait: number }
	| { kind: "done"; loot: Stack[]; encounter?: Encounter; stamina: number };

export interface EconomyOptions {
	now?: () => number;
	random?: () => number;
	/** Maximum stamina, defaults to 100. */
	staminaMax?: number;
	/** Milliseconds per stamina point, defaults to 60 seconds. */
	staminaRegenIntervalMs?: number;
}

export class EconomyError extends Error {}

const ACTIVITY_COLUMN = { hunt: "hunt_at", forage: "forage_at", daily: "daily_at" } as const;

const DEFAULT_STAMINA_MAX = 100;
const DEFAULT_STAMINA_REGEN_INTERVAL_MS = 60_000;

function validateAmount(amount: number): void {
	if (!Number.isSafeInteger(amount) || amount < 1 || amount > MAX_AMOUNT) {
		throw new EconomyError(`Choose an amount between 1 and ${MAX_AMOUNT}.`);
	}
}

export class Economy {
	readonly staminaMax: number;
	private readonly regenIntervalMs: number;
	private readonly now: () => number;
	private readonly random: () => number;
	/** Prepared statements, reused across calls. */
	private readonly statements = new Map<string, Statement>();

	constructor(
		private readonly db: Database,
		options: EconomyOptions = {},
	) {
		this.staminaMax = options.staminaMax ?? DEFAULT_STAMINA_MAX;
		this.regenIntervalMs = options.staminaRegenIntervalMs ?? DEFAULT_STAMINA_REGEN_INTERVAL_MS;
		this.now = options.now ?? Date.now;
		this.random = options.random ?? Math.random;
	}

	/** Returns a cached prepared statement for the given SQL. */
	private stmt<Row, Params extends SQLQueryBindings[]>(sql: string): Statement<Row, Params> {
		let statement = this.statements.get(sql);
		if (!statement) {
			statement = this.db.query<Row, Params>(sql);
			this.statements.set(sql, statement);
		}
		return statement as Statement<Row, Params>;
	}

	private findDen({ scope, userId }: Account): DenRow | null {
		return this.stmt<DenRow, [string, string]>(
			"SELECT * FROM dens WHERE scope = ? AND user_id = ?",
		).get(scope, userId);
	}

	private ensureDen(account: Account, now: number): DenRow {
		const existing = this.findDen(account);
		if (existing) return existing;
		const row = this.stmt<DenRow, [string, string, number, number]>(
			"INSERT INTO dens (scope, user_id, stamina, stamina_at) VALUES (?, ?, ?, ?) RETURNING *",
		).get(account.scope, account.userId, this.staminaMax, now);
		if (!row) throw new Error("Could not create den");
		return row;
	}

	private staminaAt(den: DenRow, now: number) {
		const ticks = Math.floor(Math.max(0, now - den.stamina_at) / this.regenIntervalMs);
		const stamina = Math.min(this.staminaMax, den.stamina + ticks);
		return {
			stamina,
			clock: stamina === this.staminaMax ? now : den.stamina_at + ticks * this.regenIntervalMs,
		};
	}

	den(account: Account): DenView {
		const now = this.now();
		const den = this.findDen(account);
		const cooldowns = Object.fromEntries(
			(Object.keys(ACTIVITIES) as Activity[]).map((activity) => {
				const last = den?.[ACTIVITY_COLUMN[activity]];
				const wait =
					last == null
						? 0
						: Math.min(
								ACTIVITIES[activity].cooldown,
								Math.max(0, last + ACTIVITIES[activity].cooldown - now),
							);
				return [activity, wait];
			}),
		) as Record<Activity, number>;
		return {
			stamina: den ? this.staminaAt(den, now).stamina : this.staminaMax,
			gold: den?.gold ?? 0,
			amber: den?.amber ?? 0,
			hunts: den?.hunts ?? 0,
			cooldowns,
		};
	}

	inventory({ scope, userId }: Account): Stack[] {
		return this.stmt<Stack, [string, string]>(
			"SELECT item, qty FROM resources WHERE scope = ? AND user_id = ? AND qty > 0 ORDER BY item",
		).all(scope, userId);
	}

	private add({ scope, userId }: Account, { item, qty }: Stack): void {
		this.stmt(
			`INSERT INTO resources (scope, user_id, item, qty) VALUES (?, ?, ?, ?)
			 ON CONFLICT (scope, user_id, item) DO UPDATE SET qty = qty + excluded.qty`,
		).run(scope, userId, item, qty);
	}

	private count({ scope, userId }: Account, item: ItemId): number {
		const row = this.stmt<{ qty: number }, [string, string, string]>(
			"SELECT qty FROM resources WHERE scope = ? AND user_id = ? AND item = ?",
		).get(scope, userId, item);
		return row?.qty ?? 0;
	}

	private take({ scope, userId }: Account, { item, qty }: Stack): void {
		const result = this.stmt(
			"UPDATE resources SET qty = qty - ? WHERE scope = ? AND user_id = ? AND item = ? AND qty >= ?",
		).run(qty, scope, userId, item, qty);
		if (!result.changes) throw new EconomyError(`You need ${qty} × ${ITEMS[item].name}.`);
		// Do not keep empty stacks around.
		this.stmt("DELETE FROM resources WHERE scope = ? AND user_id = ? AND item = ? AND qty = 0").run(
			scope,
			userId,
			item,
		);
	}

	private setStamina(account: Account, stamina: number, clock: number): void {
		this.stmt("UPDATE dens SET stamina = ?, stamina_at = ? WHERE scope = ? AND user_id = ?").run(
			stamina,
			clock,
			account.scope,
			account.userId,
		);
	}

	private spendStamina(account: Account, den: DenRow, cost: number, now: number): number {
		const { stamina, clock } = this.staminaAt(den, now);
		if (stamina < cost) throw new EconomyError(`You need ${cost} stamina; you have ${stamina}.`);
		const remaining = stamina - cost;
		if (cost > 0) this.setStamina(account, remaining, clock);
		return remaining;
	}

	activity(account: Account, activity: Activity): ActivityResult {
		return this.db
			.transaction((): ActivityResult => {
				const now = this.now();
				const den = this.ensureDen(account, now);
				const settings = ACTIVITIES[activity];
				const column = ACTIVITY_COLUMN[activity];
				const previous = den[column];
				// Clamp so a backwards clock jump cannot lock a command for longer
				// than its cooldown.
				const wait =
					previous === null ? 0 : Math.min(settings.cooldown, previous + settings.cooldown - now);
				if (wait > 0) return { kind: "cooldown", wait };

				const stamina = this.spendStamina(account, den, settings.stamina, now);
				const loot = gather(activity, this.random);
				for (const stack of loot) this.add(account, stack);
				this.stmt(
					`UPDATE dens SET ${column} = ?, hunts = hunts + ? WHERE scope = ? AND user_id = ?`,
				).run(now, activity === "hunt" ? 1 : 0, account.scope, account.userId);
				const encounter = activity === "daily" ? undefined : this.maybeOpenEncounter(account, now);
				return { kind: "done", loot, encounter, stamina };
			})
			.immediate();
	}

	eat(account: Account, item: ItemId): number {
		return this.db
			.transaction(() => {
				const now = this.now();
				const den = this.ensureDen(account, now);
				const { stamina, clock } = this.staminaAt(den, now);
				const food = ITEMS[item];
				if (food.stamina === 0) throw new EconomyError(`${food.name} isn't food.`);
				if (this.count(account, item) < 1)
					throw new EconomyError(`You don't have any ${food.name}.`);
				if (stamina === this.staminaMax) throw new EconomyError("Your stamina is already full.");
				this.take(account, { item, qty: 1 });
				const next = Math.min(this.staminaMax, stamina + food.stamina);
				this.setStamina(account, next, clock);
				return next - stamina;
			})
			.immediate();
	}

	give(account: Account, recipient: string, stack: Stack): void {
		validateAmount(stack.qty);
		if (recipient === account.userId) throw new EconomyError("Choose another bear.");
		this.db
			.transaction(() => {
				this.take(account, stack);
				const target = { scope: account.scope, userId: recipient };
				this.ensureDen(target, this.now());
				this.add(target, stack);
			})
			.immediate();
	}

	barter(account: Account, offer: keyof typeof BARTER, qty: number): Stack {
		validateAmount(qty);
		const { cost, reward } = BARTER[offer];
		const received = { item: reward.item, qty: reward.qty * qty };
		return this.db
			.transaction(() => {
				this.take(account, { item: cost.item, qty: cost.qty * qty });
				this.add(account, received);
				return received;
			})
			.immediate();
	}

	buy(account: Account, offer: keyof typeof MARKET): Stack {
		const { currency, price, reward } = MARKET[offer];
		return this.db
			.transaction(() => {
				const result = this.stmt(
					`UPDATE dens SET ${currency} = ${currency} - ?
				 WHERE scope = ? AND user_id = ? AND ${currency} >= ?`,
				).run(price, account.scope, account.userId, price);
				if (!result.changes)
					throw new EconomyError(`You need ${price} ${CURRENCY_NAMES[currency]}.`);
				this.add(account, reward);
				return reward;
			})
			.immediate();
	}

	encounter({ scope, userId }: Account, now = this.now()): Encounter | null {
		return this.stmt<Encounter, [string, string, number]>(
			"SELECT id, kind, expires_at AS expiresAt FROM encounters WHERE scope = ? AND user_id = ? AND expires_at > ?",
		).get(scope, userId, now);
	}

	/** Removes expired encounters, including rows of bears that never came back. */
	pruneExpired(now = this.now()): number {
		return this.stmt("DELETE FROM encounters WHERE expires_at <= ?").run(now).changes;
	}

	private maybeOpenEncounter(account: Account, now: number): Encounter | undefined {
		this.stmt("DELETE FROM encounters WHERE scope = ? AND user_id = ? AND expires_at <= ?").run(
			account.scope,
			account.userId,
			now,
		);
		if (this.encounter(account, now)) return undefined;
		const kind = rollEncounter(this.random);
		if (!kind) return undefined;
		return (
			this.stmt<Encounter, [string, string, string, number]>(
				`INSERT INTO encounters (scope, user_id, kind, expires_at) VALUES (?, ?, ?, ?)
			 RETURNING id, kind, expires_at AS expiresAt`,
			).get(account.scope, account.userId, kind, now + ENCOUNTER_LIFETIME) ?? undefined
		);
	}

	resolveEncounter(account: Account, id: number, choice: "accept" | "leave"): EncounterDefinition {
		return this.db
			.transaction(() => {
				const now = this.now();
				const encounter = this.encounter(account, now);
				if (!encounter || encounter.id !== id)
					throw new EconomyError("That encounter is no longer available.");
				const event = ENCOUNTERS[encounter.kind];
				if (!event) throw new Error(`Unknown encounter: ${encounter.kind}`);

				if (choice === "accept") {
					if (event.cost) this.take(account, event.cost);
					if (event.stamina) {
						this.spendStamina(account, this.ensureDen(account, now), event.stamina, now);
					}
					this.stmt(
						`UPDATE dens SET ${event.currency} = ${event.currency} + ? WHERE scope = ? AND user_id = ?`,
					).run(event.reward, account.scope, account.userId);
				}
				this.stmt("DELETE FROM encounters WHERE id = ?").run(id);
				return event;
			})
			.immediate();
	}

	leaderboard(scope: string, limit: number): LeaderboardEntry[] {
		return this.stmt<LeaderboardEntry, [string, number]>(
			"SELECT user_id AS userId, hunts FROM dens WHERE scope = ? AND hunts > 0 ORDER BY hunts DESC, user_id LIMIT ?",
		).all(scope, limit);
	}
}
