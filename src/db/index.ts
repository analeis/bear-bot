import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

/**
 * SQLite storage. Bear-bot keeps everything in a single file so it can be
 * deployed as a plain container with no external database to operate.
 *
 * The schema is versioned with `PRAGMA user_version`: append a migration to
 * change it, never edit an existing one.
 */

const MIGRATIONS: readonly string[] = [
	`
	CREATE TABLE dens (
		scope TEXT NOT NULL,
		user_id TEXT NOT NULL,
		stamina INTEGER NOT NULL CHECK (stamina >= 0),
		stamina_at INTEGER NOT NULL,
		hunt_at INTEGER,
		forage_at INTEGER,
		daily_at INTEGER,
		hunts INTEGER NOT NULL DEFAULT 0,
		gold INTEGER NOT NULL DEFAULT 0 CHECK (gold >= 0),
		amber INTEGER NOT NULL DEFAULT 0 CHECK (amber >= 0),
		PRIMARY KEY (scope, user_id)
	) STRICT;

	CREATE TABLE resources (
		scope TEXT NOT NULL,
		user_id TEXT NOT NULL,
		item TEXT NOT NULL,
		qty INTEGER NOT NULL CHECK (qty >= 0),
		PRIMARY KEY (scope, user_id, item),
		FOREIGN KEY (scope, user_id) REFERENCES dens (scope, user_id)
	) STRICT;

	CREATE TABLE encounters (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		scope TEXT NOT NULL,
		user_id TEXT NOT NULL,
		kind TEXT NOT NULL,
		expires_at INTEGER NOT NULL,
		UNIQUE (scope, user_id),
		FOREIGN KEY (scope, user_id) REFERENCES dens (scope, user_id)
	) STRICT;

	CREATE INDEX dens_by_hunts ON dens (scope, hunts DESC, user_id);
	`,
];

/** Reads the schema version stored in the database. */
function currentVersion(db: Database): number {
	return (db.query("PRAGMA user_version").get() as { user_version: number }).user_version;
}

/** Throws when the database was written by a newer build. */
function checkVersion(version: number): number {
	if (version > MIGRATIONS.length) {
		throw new Error(
			`Database schema v${version} is newer than this build supports (v${MIGRATIONS.length}).`,
		);
	}
	return version;
}

/** Applies any migrations the database has not seen yet. */
function migrate(db: Database): void {
	// Fast path: an up-to-date database needs no write transaction.
	if (checkVersion(currentVersion(db)) === MIGRATIONS.length) return;

	db.transaction(() => {
		// The version is re-read inside the write transaction so that two
		// processes opening the same file cannot apply a migration twice.
		for (;;) {
			const version = checkVersion(currentVersion(db));
			const sql = MIGRATIONS[version];
			if (!sql) return;
			db.exec(sql);
			db.exec(`PRAGMA user_version = ${version + 1}`);
		}
	}).immediate();
}

export function openDatabase(path: string): Database {
	if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });

	const db = new Database(path, { create: true });
	try {
		db.exec(
			"PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;",
		);
		migrate(db);
		return db;
	} catch (error) {
		db.close();
		throw error;
	}
}

/** Number of schema migrations known to this build. */
export const SCHEMA_VERSION = MIGRATIONS.length;
