CREATE TABLE accounts (id TEXT PRIMARY KEY, label TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE passkeys (id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES accounts(id), public_key TEXT NOT NULL, counter INTEGER NOT NULL, transports TEXT NOT NULL, name TEXT NOT NULL, created INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX passkey_owner ON passkeys(owner);
--> statement-breakpoint
CREATE TABLE challenges (id TEXT PRIMARY KEY, binding TEXT NOT NULL, purpose TEXT NOT NULL, challenge TEXT NOT NULL, owner TEXT, label TEXT, expires INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE sessions (hash TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES accounts(id), credential TEXT NOT NULL REFERENCES passkeys(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE notes (owner TEXT NOT NULL REFERENCES accounts(id), topic TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(owner,topic));
