package main

import (
	"context"
	"fmt"
	"log"
)

// migration is one versioned, forward-only schema change applied after the
// legacy bootstrap in main() (the CREATE TABLE IF NOT EXISTS schema plus the
// three ad hoc SQLite-only rebuild migrations above it). New schema changes
// should be a new entry appended here instead of another ad hoc ALTER TABLE
// call in main() — see runMigrations for how these get tracked and applied.
//
// up receives a sqlExecer (satisfied by both *dbTx and *sql.Tx) so it runs
// through the same rebindSQL translation as every other query in this
// package, and so it never needs to know which wrapper it got.
type migration struct {
	version     int
	description string
	up          func(tx sqlExecer) error
}

// migrations must stay ordered by version, and a version must never be
// reused or reordered once it has shipped — schema_migrations records which
// versions have already run, per database.
var migrations = []migration{
	{
		version:     1,
		description: "baseline",
		up: func(tx sqlExecer) error {
			// No-op. Every table this version would have created already
			// exists in every environment, including production, via the
			// legacy `db.Exec(schemaQuery)` CREATE TABLE IF NOT EXISTS
			// bootstrap in main(). This entry only establishes version 1 as
			// the point schema_migrations starts tracking from — future
			// schema changes are migration 2 onward.
			return nil
		},
	},
	{
		version:     2,
		description: "add_email_verification_fields_to_users",
		up: func(tx sqlExecer) error {
			if _, err := tx.Exec("ALTER TABLE users ADD COLUMN email_verified BOOLEAN NOT NULL DEFAULT FALSE"); err != nil {
				return fmt.Errorf("failed to add email_verified: %w", err)
			}
			if _, err := tx.Exec("ALTER TABLE users ADD COLUMN verification_token TEXT"); err != nil {
				return fmt.Errorf("failed to add verification_token: %w", err)
			}
			// Raw migration DDL bypasses the bootstrap schema's pgSchema type
			// translation, and Postgres has no DATETIME type. SQLite needs
			// DATETIME (not TIMESTAMPTZ) so its driver parses the column
			// into time.Time on scan.
			expiresDDL := "ALTER TABLE users ADD COLUMN verification_expires_at DATETIME"
			if t, ok := tx.(*dbTx); ok && t.backend == "postgres" {
				expiresDDL = pgSchema(expiresDDL)
			}
			if _, err := tx.Exec(expiresDDL); err != nil {
				return fmt.Errorf("failed to add verification_expires_at: %w", err)
			}
			// Existing accounts are grandfathered as verified
			if _, err := tx.Exec("UPDATE users SET email_verified = TRUE"); err != nil {
				return fmt.Errorf("failed to grandfather existing users: %w", err)
			}
			return nil
		},
	},
	{
		version:     3,
		description: "add_run_metadata_columns",
		up: func(tx sqlExecer) error {
			// Deliberately nullable, no default, no backfill: rows created
			// before this migration ran a mix of deploy and destroy with no
			// reliable way to recover which after the fact. Legacy rows stay
			// NULL and render "—" client-side, exactly as they do today —
			// only new rows going forward get a real value (see
			// obsidian_memory/08.6 section 2.1/2.2).
			if _, err := tx.Exec("ALTER TABLE pipeline_runs ADD COLUMN run_type TEXT"); err != nil {
				return fmt.Errorf("failed to add run_type: %w", err)
			}
			if _, err := tx.Exec("ALTER TABLE pipeline_runs ADD COLUMN target TEXT"); err != nil {
				return fmt.Errorf("failed to add target: %w", err)
			}
			return nil
		},
	},
	{
		version:     4,
		description: "add_onboarding_dismissed_to_users",
		up: func(tx sqlExecer) error {
			// Nullable, no default: NULL means "never dismissed" (the
			// dashboard's onboarding checklist still shows), non-NULL is the
			// dismissal timestamp. Same DATETIME/pgSchema dance as migration
			// 2's verification_expires_at — see its comment for why.
			ddl := "ALTER TABLE users ADD COLUMN onboarding_dismissed_at DATETIME"
			if t, ok := tx.(*dbTx); ok && t.backend == "postgres" {
				ddl = pgSchema(ddl)
			}
			if _, err := tx.Exec(ddl); err != nil {
				return fmt.Errorf("failed to add onboarding_dismissed_at: %w", err)
			}
			return nil
		},
	},
	{
		version:     5,
		description: "add_activity_events_table",
		up: func(tx sqlExecer) error {
			// No FK constraints, deliberately: this is an append-only audit
			// log, not a referential-integrity-checked table — a deleted
			// project or user shouldn't either block the deletion (as a
			// RESTRICT FK would) or silently erase its own history (as a
			// CASCADE FK would). team_id is a convenience denormalization
			// (see insertActivityEvent) so team-scoped reads don't need a
			// JOIN through projects; it's looked up once at insert time and
			// never updated afterward, so a project moved to a different
			// team later keeps its old events' original team_id — that's the
			// honest historical record, not a bug.
			ddl := `CREATE TABLE activity_events (
				id TEXT PRIMARY KEY,
				team_id TEXT,
				project_id TEXT,
				actor_id TEXT,
				kind TEXT NOT NULL,
				payload_json TEXT NOT NULL DEFAULT '{}',
				created_at DATETIME DEFAULT CURRENT_TIMESTAMP
			)`
			if t, ok := tx.(*dbTx); ok && t.backend == "postgres" {
				ddl = pgSchema(ddl)
			}
			if _, err := tx.Exec(ddl); err != nil {
				return fmt.Errorf("failed to create activity_events: %w", err)
			}
			if _, err := tx.Exec("CREATE INDEX idx_activity_events_team_id ON activity_events(team_id, created_at)"); err != nil {
				return fmt.Errorf("failed to create activity_events team index: %w", err)
			}
			return nil
		},
	},
	{
		version:     6,
		description: "add_archived_at_to_projects",
		up: func(tx sqlExecer) error {
			// Nullable, no default: NULL means "active" (today's only state,
			// unchanged for every existing row), non-NULL is the archive
			// timestamp. Same DATETIME/pgSchema dance as migration 4's
			// onboarding_dismissed_at.
			ddl := "ALTER TABLE projects ADD COLUMN archived_at DATETIME"
			if t, ok := tx.(*dbTx); ok && t.backend == "postgres" {
				ddl = pgSchema(ddl)
			}
			if _, err := tx.Exec(ddl); err != nil {
				return fmt.Errorf("failed to add archived_at: %w", err)
			}
			return nil
		},
	},
	{
		version:     7,
		description: "add_expires_at_to_cloud_credentials",
		up: func(tx sqlExecer) error {
			// Nullable, no default: NULL means "no expiry tracked" (every
			// existing row, and every new one unless the caller opts in via
			// create/rotate's optional expires_at field). Same DATETIME/
			// pgSchema dance as migration 4's onboarding_dismissed_at.
			ddl := "ALTER TABLE cloud_credentials ADD COLUMN expires_at DATETIME"
			if t, ok := tx.(*dbTx); ok && t.backend == "postgres" {
				ddl = pgSchema(ddl)
			}
			if _, err := tx.Exec(ddl); err != nil {
				return fmt.Errorf("failed to add expires_at: %w", err)
			}
			return nil
		},
	},
	{
		version:     8,
		description: "add_password_resets_table",
		up: func(tx sqlExecer) error {
			// token_hash, never the raw token (08.5 item G3's explicit spec) —
			// same reasoning as any credential secret in this app: a DB read
			// (backup, replica, compromised query) must not hand out something
			// directly usable to reset an account's password. used_at is
			// nullable rather than a DELETE-on-use so there's an audit trail;
			// single-use is enforced by checking used_at IS NULL at lookup time.
			ddl := `CREATE TABLE password_resets (
				id TEXT PRIMARY KEY,
				user_id TEXT NOT NULL,
				token_hash TEXT NOT NULL,
				expires_at DATETIME NOT NULL,
				used_at DATETIME,
				created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
				FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
			)`
			if t, ok := tx.(*dbTx); ok && t.backend == "postgres" {
				ddl = pgSchema(ddl)
			}
			if _, err := tx.Exec(ddl); err != nil {
				return fmt.Errorf("failed to create password_resets: %w", err)
			}
			if _, err := tx.Exec("CREATE INDEX idx_password_resets_token_hash ON password_resets(token_hash)"); err != nil {
				return fmt.Errorf("failed to create password_resets token_hash index: %w", err)
			}
			if _, err := tx.Exec("CREATE INDEX idx_password_resets_user_id ON password_resets(user_id)"); err != nil {
				return fmt.Errorf("failed to create password_resets user_id index: %w", err)
			}
			return nil
		},
	},
	{
		version:     9,
		description: "add_avatar_url_to_users",
		up: func(tx sqlExecer) error {
			// Nullable, no default: NULL means "no avatar set" (every existing
			// row), every UI spot that renders it falls back to initials. Plain
			// TEXT needs no DATETIME/pgSchema dance (that's only for date/time
			// columns — see migration 2's verification_expires_at comment).
			if _, err := tx.Exec("ALTER TABLE users ADD COLUMN avatar_url TEXT"); err != nil {
				return fmt.Errorf("failed to add avatar_url: %w", err)
			}
			return nil
		},
	},
	{
		version:     10,
		description: "add_pending_email_change_to_users",
		up: func(tx sqlExecer) error {
			// Columns on `users`, not a separate table like password_resets —
			// there's only ever one *live* pending change per account (a new
			// request overwrites the old one), so there's no history worth
			// keeping and no separate single-use/audit bookkeeping needed the
			// way password_resets' used_at provides. token_hash follows the
			// same "never store the raw token" reasoning as password_resets.
			if _, err := tx.Exec("ALTER TABLE users ADD COLUMN pending_email TEXT"); err != nil {
				return fmt.Errorf("failed to add pending_email: %w", err)
			}
			if _, err := tx.Exec("ALTER TABLE users ADD COLUMN pending_email_token_hash TEXT"); err != nil {
				return fmt.Errorf("failed to add pending_email_token_hash: %w", err)
			}
			ddl := "ALTER TABLE users ADD COLUMN pending_email_expires_at DATETIME"
			if t, ok := tx.(*dbTx); ok && t.backend == "postgres" {
				ddl = pgSchema(ddl)
			}
			if _, err := tx.Exec(ddl); err != nil {
				return fmt.Errorf("failed to add pending_email_expires_at: %w", err)
			}
			if _, err := tx.Exec("CREATE INDEX idx_users_pending_email_token_hash ON users(pending_email_token_hash)"); err != nil {
				return fmt.Errorf("failed to create pending_email_token_hash index: %w", err)
			}
			return nil
		},
	},
	{
		version:     11,
		description: "add_billing_to_teams",
		up: func(tx sqlExecer) error {
			// plan moves from users (one flat value) to teams: product-memory
			// 08.5 item G1 — billing is per-team/seat-based ($19/user/month),
			// and a user can belong to many teams (their personal team plus
			// any they're invited into), so "the user's plan" was never a
			// coherent single value once billing became real. users.plan is
			// left in place (harmless, unused going forward) rather than
			// dropped — SQLite's DROP COLUMN support is version-dependent and
			// this column carries no data worth preserving or risk worth
			// taking to remove.
			//
			// No inline CHECK (unlike users.plan's CREATE-TABLE-time one) —
			// no existing migration in this file has proven ALTER TABLE ADD
			// COLUMN ... CHECK across both the SQLite and Postgres paths this
			// package supports, and validity is already enforced in Go at
			// every write site, so it's not worth being the first to try.
			if _, err := tx.Exec("ALTER TABLE teams ADD COLUMN plan TEXT NOT NULL DEFAULT 'FREE'"); err != nil {
				return fmt.Errorf("failed to add plan: %w", err)
			}
			// billing_provider is nullable and currently only ever "paddle"
			// when set — see the BillingProvider interface in billing.go.
			// Kept as a plain string column (not an enum/CHECK) specifically
			// so a future direct-integrator provider (Stripe once invited,
			// Razorpay, ...) is a new value, not a schema change.
			if _, err := tx.Exec("ALTER TABLE teams ADD COLUMN billing_provider TEXT"); err != nil {
				return fmt.Errorf("failed to add billing_provider: %w", err)
			}
			if _, err := tx.Exec("ALTER TABLE teams ADD COLUMN billing_customer_id TEXT"); err != nil {
				return fmt.Errorf("failed to add billing_customer_id: %w", err)
			}
			if _, err := tx.Exec("ALTER TABLE teams ADD COLUMN billing_subscription_id TEXT"); err != nil {
				return fmt.Errorf("failed to add billing_subscription_id: %w", err)
			}
			// subscription_status is the provider's own status string
			// (Paddle: active/trialing/past_due/paused/canceled), not
			// normalized further — the only thing this app currently branches
			// on is plan (FREE vs PRO/ENTERPRISE), set directly from the
			// webhook handler's event-type switch, not derived from this
			// column. This exists for display (the account's billing card)
			// and so dunning/paused state isn't silently indistinguishable
			// from active.
			if _, err := tx.Exec("ALTER TABLE teams ADD COLUMN subscription_status TEXT"); err != nil {
				return fmt.Errorf("failed to add subscription_status: %w", err)
			}
			if _, err := tx.Exec("ALTER TABLE teams ADD COLUMN subscription_seats INTEGER"); err != nil {
				return fmt.Errorf("failed to add subscription_seats: %w", err)
			}
			periodEndDDL := "ALTER TABLE teams ADD COLUMN current_period_end DATETIME"
			if t, ok := tx.(*dbTx); ok && t.backend == "postgres" {
				periodEndDDL = pgSchema(periodEndDDL)
			}
			if _, err := tx.Exec(periodEndDDL); err != nil {
				return fmt.Errorf("failed to add current_period_end: %w", err)
			}
			if _, err := tx.Exec("CREATE INDEX idx_teams_billing_customer_id ON teams(billing_customer_id)"); err != nil {
				return fmt.Errorf("failed to create billing_customer_id index: %w", err)
			}

			// Paddle retries a webhook delivery (same event_id) until it gets
			// a 2xx or its retry budget is exhausted, so every handler must
			// be idempotent. Subscription/customer updates are naturally
			// idempotent (UPSERT-by-resource-id via plain UPDATEs keyed on
			// billing_subscription_id), but there's no resource id to key a
			// plan *change* UPDATE on in the same way — so this ledger exists
			// specifically to dedupe on the one thing every Paddle event
			// guarantees: event_id.
			ledgerDDL := `CREATE TABLE billing_webhook_events (
				event_id TEXT PRIMARY KEY,
				provider TEXT NOT NULL,
				event_type TEXT NOT NULL,
				processed_at DATETIME DEFAULT CURRENT_TIMESTAMP
			)`
			if t, ok := tx.(*dbTx); ok && t.backend == "postgres" {
				ledgerDDL = pgSchema(ledgerDDL)
			}
			if _, err := tx.Exec(ledgerDDL); err != nil {
				return fmt.Errorf("failed to create billing_webhook_events: %w", err)
			}
			return nil
		},
	},
	{
		version:     12,
		description: "add_tier_to_templates",
		up: func(tx sqlExecer) error {
			// Real Pro gating for templates (product-memory 08.5 item F1),
			// replacing the catalog's old decorative per-id-hash "Pro" badge.
			// Plain TEXT, no inline CHECK — same reasoning as migration 11's
			// teams.plan: validity is enforced in Go and no migration here has
			// proven ALTER ... ADD COLUMN ... CHECK on both backends.
			if _, err := tx.Exec("ALTER TABLE templates ADD COLUMN tier TEXT NOT NULL DEFAULT 'FREE'"); err != nil {
				return fmt.Errorf("failed to add tier: %w", err)
			}
			// Databases seeded before tiers existed: apply the same curated
			// list the seeder uses for fresh ones (proSeedTemplateTitles).
			for title := range proSeedTemplateTitles {
				if _, err := tx.Exec("UPDATE templates SET tier = 'PRO' WHERE author_user_id = 'whiparc_official' AND title = ?", title); err != nil {
					return fmt.Errorf("failed to mark %q PRO: %w", title, err)
				}
			}
			return nil
		},
	},
	{
		version:     13,
		description: "add_user_avatars_table",
		up: func(tx sqlExecer) error {
			// Uploaded avatar bytes live in their own table so ordinary user
			// queries never drag a BLOB along. `key` is the random public
			// identifier served at /api/avatars/{key} and is regenerated on
			// every upload. FK cascade means deleting a user (account
			// deletion) removes their avatar with no extra code path.
			ddl := `CREATE TABLE user_avatars (
				user_id TEXT PRIMARY KEY,
				key TEXT UNIQUE NOT NULL,
				mime TEXT NOT NULL,
				data BLOB NOT NULL,
				updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
				FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
			)`
			if t, ok := tx.(*dbTx); ok && t.backend == "postgres" {
				ddl = pgSchema(ddl)
			}
			if _, err := tx.Exec(ddl); err != nil {
				return fmt.Errorf("failed to create user_avatars: %w", err)
			}
			// Before this migration avatar_url could only ever be a
			// user-pasted external URL. Those are the exact thing the upload
			// flow replaces (every viewer's browser fetched an arbitrary
			// third-party host), so they are cleared; users fall back to
			// initials until they upload an image.
			if _, err := tx.Exec("UPDATE users SET avatar_url = NULL WHERE avatar_url IS NOT NULL"); err != nil {
				return fmt.Errorf("failed to clear legacy external avatar URLs: %w", err)
			}
			return nil
		},
	},
	{
		version:     14,
		description: "add_email_capture_tables",
		up: func(tx sqlExecer) error {
			// Marketing-site email capture (footer newsletter signup, contact
			// form) plus the inbound-mail archive. None of these reference
			// users: a subscriber or correspondent is usually not an
			// account holder, and deleting an account must not silently
			// erase a consent record that belongs to the address.
			//
			// newsletter_subscribers keeps only what double opt-in needs as
			// evidence (confirmed_at, source) and deliberately NOT the
			// signup IP. confirm_token_hash is a sha256 of a single-use
			// random token; unsubscribe_token is stored raw because it has
			// to be re-embedded in every later email and can only ever
			// unsubscribe, never act on an account.
			statements := []struct {
				name string
				ddl  string
			}{
				{"newsletter_subscribers", `CREATE TABLE newsletter_subscribers (
					id TEXT PRIMARY KEY,
					email TEXT UNIQUE NOT NULL,
					status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'unsubscribed')),
					confirm_token_hash TEXT,
					confirm_expires_at DATETIME,
					unsubscribe_token TEXT UNIQUE NOT NULL,
					source TEXT,
					confirmation_sent_at DATETIME,
					confirmed_at DATETIME,
					unsubscribed_at DATETIME,
					created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
					updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
				)`},
				{"idx_newsletter_confirm_token", `CREATE INDEX idx_newsletter_confirm_token ON newsletter_subscribers(confirm_token_hash)`},
				{"contact_messages", `CREATE TABLE contact_messages (
					id TEXT PRIMARY KEY,
					name TEXT NOT NULL,
					email TEXT NOT NULL,
					message TEXT NOT NULL,
					status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'read', 'archived')),
					created_at DATETIME DEFAULT CURRENT_TIMESTAMP
				)`},
				{"idx_contact_messages_email", `CREATE INDEX idx_contact_messages_email ON contact_messages(email, created_at)`},
				// message_id is the provider's own id for the message and is
				// UNIQUE so a retried webhook delivery is idempotent. NULLs
				// are distinct in both SQLite and Postgres, so providers
				// that send no id simply are not de-duplicated.
				{"inbound_emails", `CREATE TABLE inbound_emails (
					id TEXT PRIMARY KEY,
					message_id TEXT UNIQUE,
					from_email TEXT NOT NULL,
					from_name TEXT,
					to_email TEXT NOT NULL,
					subject TEXT,
					text_body TEXT,
					html_body TEXT,
					received_at DATETIME DEFAULT CURRENT_TIMESTAMP
				)`},
			}
			for _, s := range statements {
				ddl := s.ddl
				if t, ok := tx.(*dbTx); ok && t.backend == "postgres" {
					ddl = pgSchema(ddl)
				}
				if _, err := tx.Exec(ddl); err != nil {
					return fmt.Errorf("failed to create %s: %w", s.name, err)
				}
			}
			return nil
		},
	},
	{
		version:     15,
		description: "add_tour_completed_to_users",
		up: func(tx sqlExecer) error {
			// Nullable timestamp, same shape as migration 4's
			// onboarding_dismissed_at: NULL means the guided dashboard tour
			// has not been finished or skipped yet. Kept separate from that
			// column on purpose, the checklist and the tour are dismissed
			// independently.
			ddl := "ALTER TABLE users ADD COLUMN tour_completed_at DATETIME"
			if t, ok := tx.(*dbTx); ok && t.backend == "postgres" {
				ddl = pgSchema(ddl)
			}
			if _, err := tx.Exec(ddl); err != nil {
				return fmt.Errorf("failed to add tour_completed_at: %w", err)
			}
			// Accounts that exist when this ships are grandfathered as
			// having seen it (same approach as migration 2's
			// email_verified): the tour is for first-time users, and
			// replaying it for everyone on deploy would be noise.
			if _, err := tx.Exec("UPDATE users SET tour_completed_at = datetime('now')"); err != nil {
				return fmt.Errorf("failed to grandfather existing users: %w", err)
			}
			return nil
		},
	},
	{
		version:     16,
		description: "add_template_contributions",
		up: func(tx sqlExecer) error {
			// Suggest-changes workflow for the template catalog (product-memory
			// 10.1 Phase 7): a contributor submits a snapshot of their own
			// project's canvas against a template; the template's author (or a
			// curator, for official templates) accepts it, which replaces the
			// template's canvas, or rejects it. contributor_user_id has no FK,
			// same as templates.author_user_id; account deletion removes these
			// rows explicitly.
			statements := []struct {
				name string
				ddl  string
			}{
				{"template_contributions", `CREATE TABLE template_contributions (
					id TEXT PRIMARY KEY,
					template_id TEXT NOT NULL,
					contributor_user_id TEXT NOT NULL,
					source_project_id TEXT,
					note TEXT NOT NULL,
					nodes_json TEXT NOT NULL,
					edges_json TEXT NOT NULL,
					viewport_json TEXT NOT NULL DEFAULT '{"x":0,"y":0,"zoom":1}',
					status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACCEPTED', 'REJECTED')),
					reviewer_user_id TEXT,
					review_note TEXT,
					created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
					reviewed_at DATETIME,
					FOREIGN KEY (template_id) REFERENCES templates(id) ON DELETE CASCADE
				)`},
				{"idx_template_contributions_template", `CREATE INDEX idx_template_contributions_template ON template_contributions(template_id, status)`},
				{"idx_template_contributions_contributor", `CREATE INDEX idx_template_contributions_contributor ON template_contributions(contributor_user_id)`},
			}
			for _, s := range statements {
				ddl := s.ddl
				if t, ok := tx.(*dbTx); ok && t.backend == "postgres" {
					ddl = pgSchema(ddl)
				}
				if _, err := tx.Exec(ddl); err != nil {
					return fmt.Errorf("failed to create %s: %w", s.name, err)
				}
			}
			return nil
		},
	},
	{
		version:     17,
		description: "add_workspace_tour_completed_to_users",
		up: func(tx sqlExecer) error {
			// Same shape and reasoning as migration 15's tour_completed_at, for
			// the first-visit workspace tour: NULL means not finished or
			// skipped yet. A separate column because the two tours are
			// independent (a user can reach a workspace without ever seeing
			// the dashboard tour, and the reverse).
			ddl := "ALTER TABLE users ADD COLUMN workspace_tour_completed_at DATETIME"
			if t, ok := tx.(*dbTx); ok && t.backend == "postgres" {
				ddl = pgSchema(ddl)
			}
			if _, err := tx.Exec(ddl); err != nil {
				return fmt.Errorf("failed to add workspace_tour_completed_at: %w", err)
			}
			// Existing accounts have, by definition, already found their way
			// around a workspace; only accounts created from here on get it.
			if _, err := tx.Exec("UPDATE users SET workspace_tour_completed_at = datetime('now')"); err != nil {
				return fmt.Errorf("failed to grandfather existing users: %w", err)
			}
			return nil
		},
	},
	{
		version:     18,
		description: "add_ai_generations_table",
		up: func(tx sqlExecer) error {
			// One row per AI-mode generation attempt, successful or not: the
			// daily cap counts attempts (a failed call still costs money), and
			// the token columns are the billing data a credits system will need
			// later. The prompt is deliberately not stored. No FKs, for the same
			// reason as activity_events: this is a usage log, and deleting a
			// project or user must neither be blocked by it nor erase it.
			ddl := `CREATE TABLE ai_generations (
				id TEXT PRIMARY KEY,
				user_id TEXT NOT NULL,
				project_id TEXT NOT NULL,
				model TEXT NOT NULL DEFAULT '',
				input_tokens INTEGER NOT NULL DEFAULT 0,
				output_tokens INTEGER NOT NULL DEFAULT 0,
				outcome TEXT NOT NULL,
				created_at DATETIME DEFAULT CURRENT_TIMESTAMP
			)`
			if t, ok := tx.(*dbTx); ok && t.backend == "postgres" {
				ddl = pgSchema(ddl)
			}
			if _, err := tx.Exec(ddl); err != nil {
				return fmt.Errorf("failed to create ai_generations: %w", err)
			}
			if _, err := tx.Exec("CREATE INDEX idx_ai_generations_user ON ai_generations(user_id, created_at)"); err != nil {
				return fmt.Errorf("failed to create ai_generations user index: %w", err)
			}
			return nil
		},
	},
	{
		version:     19,
		description: "add_arena_cases_table",
		up: func(tx sqlExecer) error {
			// The Arena case catalog, loaded from case folders by the
			// arena-import subcommand (arena_import.go). version counts content
			// changes, so an attempt can record which version of a case it
			// played. num is not UNIQUE here: a retired case keeps its number, so
			// the importer enforces uniqueness among the cases still in use.
			// checks_json is reserved for the acceptance checks; nothing writes it
			// yet and no handler returns it.
			ddl := `CREATE TABLE arena_cases (
				id TEXT PRIMARY KEY,
				slug TEXT NOT NULL UNIQUE,
				num INTEGER NOT NULL,
				title TEXT NOT NULL,
				category TEXT NOT NULL,
				difficulty TEXT NOT NULL CHECK (difficulty IN ('Easy', 'Medium', 'Hard')),
				points INTEGER NOT NULL,
				version INTEGER NOT NULL DEFAULT 1,
				content_hash TEXT NOT NULL,
				status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'live', 'retired')),
				hosted_free BOOLEAN NOT NULL DEFAULT FALSE,
				sandbox_needs TEXT NOT NULL DEFAULT '[]',
				intro_json TEXT NOT NULL,
				workspace_json TEXT NOT NULL,
				seed_canvas_json TEXT NOT NULL,
				rules_json TEXT NOT NULL,
				checks_json TEXT NOT NULL DEFAULT '[]',
				created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
				updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
			)`
			if t, ok := tx.(*dbTx); ok && t.backend == "postgres" {
				ddl = pgSchema(ddl)
			}
			if _, err := tx.Exec(ddl); err != nil {
				return fmt.Errorf("failed to create arena_cases: %w", err)
			}
			return nil
		},
	},
	{
		version:     20,
		description: "add_arena_player_tables",
		up: func(tx sqlExecer) error {
			// The Arena player profile. No FKs, as with activity_events: these are
			// scoring records, and account deletion removes them explicitly
			// (account_delete.go) so SQLite and Postgres behave alike.
			//
			// arena_points is the ledger and the source of truth: append only, one
			// row per award. arena_players holds a cache of it (totals, solved
			// count, rank tiebreak) that arena-recount can rebuild from the ledger
			// and arena_daily. handle_key is the lowercased handle, so uniqueness
			// ignores case; both handle columns are NULL until the player picks one.
			// points_reached_at is when points_total last grew: of two players on
			// the same total, the one who got there first ranks higher.
			//
			// The partial unique index is what stops a case being scored twice for
			// one player; daily and streak awards are not tied to a case, so they
			// are not covered by it. day is a UTC 'YYYY-MM-DD'.
			stmts := []struct{ what, ddl string }{
				{"arena_players", `CREATE TABLE arena_players (
					user_id TEXT PRIMARY KEY,
					handle TEXT,
					handle_key TEXT UNIQUE,
					on_leaderboard BOOLEAN NOT NULL DEFAULT TRUE,
					points_total INTEGER NOT NULL DEFAULT 0,
					points_season INTEGER NOT NULL DEFAULT 0,
					season TEXT NOT NULL DEFAULT 's1',
					solved INTEGER NOT NULL DEFAULT 0,
					streak_current INTEGER NOT NULL DEFAULT 0,
					streak_best INTEGER NOT NULL DEFAULT 0,
					last_active_day TEXT,
					points_reached_at DATETIME,
					created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
					updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
				)`},
				{"arena_points", `CREATE TABLE arena_points (
					id TEXT PRIMARY KEY,
					user_id TEXT NOT NULL,
					case_id TEXT NOT NULL,
					attempt_id TEXT,
					kind TEXT NOT NULL CHECK (kind IN ('solve', 'daily', 'streak')),
					points INTEGER NOT NULL,
					season TEXT NOT NULL,
					created_at DATETIME DEFAULT CURRENT_TIMESTAMP
				)`},
				{"arena_points solve index", "CREATE UNIQUE INDEX idx_arena_points_solve ON arena_points(user_id, case_id) WHERE kind = 'solve'"},
				{"arena_points user index", "CREATE INDEX idx_arena_points_user ON arena_points(user_id)"},
				{"arena_daily", `CREATE TABLE arena_daily (
					user_id TEXT NOT NULL,
					day TEXT NOT NULL,
					runs INTEGER NOT NULL DEFAULT 0,
					solves INTEGER NOT NULL DEFAULT 0,
					PRIMARY KEY (user_id, day)
				)`},
			}
			for _, s := range stmts {
				ddl := s.ddl
				if t, ok := tx.(*dbTx); ok && t.backend == "postgres" {
					ddl = pgSchema(ddl)
				}
				if _, err := tx.Exec(ddl); err != nil {
					return fmt.Errorf("failed to create %s: %w", s.what, err)
				}
			}
			return nil
		},
	},
	{
		version:     21,
		description: "add_arena_attempt_tables",
		up: func(tx sqlExecer) error {
			// An attempt is one player working on one case: the canvas they have
			// got to, and how often they checked it. There is at most one active
			// attempt per player and case. arena_check_results keeps what the
			// check engine said, with its version, so a result can be explained
			// later. No FKs, as with the other Arena tables.
			return execArenaDDL(tx, []arenaDDL{
				{"arena_attempts", `CREATE TABLE arena_attempts (
					id TEXT PRIMARY KEY,
					user_id TEXT NOT NULL,
					case_id TEXT NOT NULL,
					case_version INTEGER NOT NULL,
					status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'solved', 'abandoned')),
					canvas_json TEXT NOT NULL,
					canvas_version INTEGER NOT NULL DEFAULT 1,
					validates INTEGER NOT NULL DEFAULT 0,
					runs INTEGER NOT NULL DEFAULT 0,
					created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
					updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
					solved_at DATETIME
				)`},
				{"arena_attempts active index", "CREATE UNIQUE INDEX idx_arena_attempts_active ON arena_attempts(user_id, case_id) WHERE status = 'active'"},
				{"arena_attempts user index", "CREATE INDEX idx_arena_attempts_user ON arena_attempts(user_id)"},
				{"arena_check_results", `CREATE TABLE arena_check_results (
					id TEXT PRIMARY KEY,
					attempt_id TEXT NOT NULL,
					user_id TEXT NOT NULL,
					mode TEXT NOT NULL CHECK (mode IN ('validate', 'run')),
					run_id TEXT,
					canvas_version INTEGER NOT NULL,
					engine_version TEXT NOT NULL,
					results_json TEXT NOT NULL,
					passed INTEGER NOT NULL,
					total INTEGER NOT NULL,
					created_at DATETIME DEFAULT CURRENT_TIMESTAMP
				)`},
				{"arena_check_results index", "CREATE INDEX idx_arena_check_results_attempt ON arena_check_results(attempt_id, created_at)"},
				{"arena_check_results user index", "CREATE INDEX idx_arena_check_results_user ON arena_check_results(user_id)"},
			})
		},
	},
	{
		version:     22,
		description: "add_arena_run_tables",
		up: func(tx sqlExecer) error {
			// A Run: the canvas as it was when the player pressed Run, waiting
			// for the worker or done, and the events its console replays. One
			// run per player at a time. seconds_used is what the free plan's
			// weekly hosted time counts; a run that ends in an error keeps it 0.
			//
			// arena_points is rebuilt so that a daily or streak bonus, which
			// belongs to no case, can be a row: case_id becomes nullable and
			// day makes each bonus payable once a day.
			return execArenaDDL(tx, []arenaDDL{
				{"arena_runs", `CREATE TABLE arena_runs (
					id TEXT PRIMARY KEY,
					attempt_id TEXT NOT NULL,
					user_id TEXT NOT NULL,
					case_id TEXT NOT NULL,
					status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'passed', 'failed', 'error')),
					canvas_json TEXT NOT NULL,
					canvas_version INTEGER NOT NULL,
					log_wanted BOOLEAN NOT NULL DEFAULT FALSE,
					seconds_used INTEGER NOT NULL DEFAULT 0,
					created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
					claimed_at DATETIME,
					finished_at DATETIME
				)`},
				{"arena_runs active index", "CREATE UNIQUE INDEX idx_arena_runs_active ON arena_runs(user_id) WHERE status IN ('queued', 'running')"},
				{"arena_runs queue index", "CREATE INDEX idx_arena_runs_queue ON arena_runs(status, created_at)"},
				{"arena_runs user index", "CREATE INDEX idx_arena_runs_user ON arena_runs(user_id, created_at)"},
				{"arena_run_events", `CREATE TABLE arena_run_events (
					run_id TEXT NOT NULL,
					seq INTEGER NOT NULL,
					type TEXT NOT NULL,
					payload_json TEXT NOT NULL,
					created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
					PRIMARY KEY (run_id, seq)
				)`},
				{"arena_points with bonuses", `CREATE TABLE arena_points_new (
					id TEXT PRIMARY KEY,
					user_id TEXT NOT NULL,
					case_id TEXT,
					attempt_id TEXT,
					kind TEXT NOT NULL CHECK (kind IN ('solve', 'daily', 'streak')),
					points INTEGER NOT NULL,
					season TEXT NOT NULL,
					day TEXT,
					source TEXT NOT NULL DEFAULT 'web',
					created_at DATETIME DEFAULT CURRENT_TIMESTAMP
				)`},
				{"arena_points rows", `INSERT INTO arena_points_new (id, user_id, case_id, attempt_id, kind, points, season, created_at)
					SELECT id, user_id, case_id, attempt_id, kind, points, season, created_at FROM arena_points`},
				{"arena_points old table", "DROP TABLE arena_points"},
				{"arena_points rename", "ALTER TABLE arena_points_new RENAME TO arena_points"},
				{"arena_points solve index", "CREATE UNIQUE INDEX idx_arena_points_solve ON arena_points(user_id, case_id) WHERE kind = 'solve'"},
				{"arena_points bonus index", "CREATE UNIQUE INDEX idx_arena_points_bonus ON arena_points(user_id, kind, day) WHERE kind <> 'solve'"},
				{"arena_points user index", "CREATE INDEX idx_arena_points_user ON arena_points(user_id, created_at)"},
				{"arena_players last_pass_day", "ALTER TABLE arena_players ADD COLUMN last_pass_day TEXT"},
				{"arena_daily passes", "ALTER TABLE arena_daily ADD COLUMN passes INTEGER NOT NULL DEFAULT 0"},
			})
		},
	},
	{
		version:     23,
		description: "add_arena_hints",
		up: func(tx sqlExecer) error {
			// Arcie's scripted hints, from a case's private hints.yaml, and
			// which of them a player has taken.
			return execArenaDDL(tx, []arenaDDL{
				{"arena_cases hints", "ALTER TABLE arena_cases ADD COLUMN hints_json TEXT NOT NULL DEFAULT 'null'"},
				{"arena_hints", `CREATE TABLE arena_hints (
					user_id TEXT NOT NULL,
					case_id TEXT NOT NULL,
					level INTEGER NOT NULL,
					cost INTEGER NOT NULL DEFAULT 0,
					created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
					PRIMARY KEY (user_id, case_id, level)
				)`},
			})
		},
	},
	{
		version:     24,
		description: "add_arena_account_tables",
		up: func(tx sqlExecer) error {
			return execArenaDDL(tx, []arenaDDL{
				{"auth_sessions", `CREATE TABLE auth_sessions (
					id TEXT PRIMARY KEY,
					user_id TEXT NOT NULL,
					user_agent TEXT NOT NULL DEFAULT '',
					created_at DATETIME NOT NULL,
					last_seen_at DATETIME NOT NULL,
					expires_at BIGINT NOT NULL,
					revoked_at DATETIME
				)`},
				{"auth_sessions index", `CREATE INDEX idx_auth_sessions_user ON auth_sessions (user_id)`},
				{"auth_cutoffs", `CREATE TABLE auth_cutoffs (user_id TEXT PRIMARY KEY, not_before BIGINT NOT NULL, keep_sid TEXT NOT NULL DEFAULT '')`},
				{"arena_device_codes", `CREATE TABLE arena_device_codes (
					device_hash TEXT PRIMARY KEY,
					user_code TEXT NOT NULL UNIQUE,
					user_id TEXT,
					machine TEXT NOT NULL DEFAULT '',
					os TEXT NOT NULL DEFAULT '',
					expires_at BIGINT NOT NULL
				)`},
				{"arena_email_prefs", `CREATE TABLE arena_email_prefs (
					user_id TEXT PRIMARY KEY,
					streak_reminder BOOLEAN NOT NULL DEFAULT TRUE,
					streak_lost BOOLEAN NOT NULL DEFAULT TRUE,
					case_unlocked BOOLEAN NOT NULL DEFAULT TRUE,
					weekly_summary BOOLEAN NOT NULL DEFAULT TRUE
				)`},
				{"arena_jobs", `CREATE TABLE arena_jobs (job TEXT NOT NULL, period TEXT NOT NULL, PRIMARY KEY (job, period))`},
				{"arena_submissions", `CREATE TABLE arena_submissions (
					id TEXT PRIMARY KEY,
					user_id TEXT NOT NULL,
					slug TEXT UNIQUE,
					status TEXT NOT NULL,
					draft_json TEXT NOT NULL,
					title TEXT NOT NULL,
					category TEXT NOT NULL,
					difficulty TEXT NOT NULL,
					reviewer_note TEXT NOT NULL DEFAULT '',
					test_json TEXT NOT NULL DEFAULT '',
					created_at DATETIME NOT NULL,
					updated_at DATETIME NOT NULL,
					sent_at DATETIME
				)`},
				{"arena_waitlist", `CREATE TABLE arena_waitlist (
					email TEXT PRIMARY KEY,
					team_size TEXT NOT NULL DEFAULT '',
					uses_json TEXT NOT NULL DEFAULT '[]',
					note TEXT NOT NULL DEFAULT '',
					created_at DATETIME DEFAULT CURRENT_TIMESTAMP
				)`},
			})
		},
	},
	{
		version:     25,
		description: "add_arcie_tables",
		up: func(tx sqlExecer) error {
			return execArenaDDL(tx, []arenaDDL{
				{"arcie_profiles", `CREATE TABLE arcie_profiles (
					user_id TEXT PRIMARY KEY,
					ai_on BOOLEAN NOT NULL DEFAULT TRUE,
					voice_on BOOLEAN NOT NULL DEFAULT FALSE,
					last_line_at BIGINT NOT NULL DEFAULT 0,
					recent_json TEXT NOT NULL DEFAULT '[]',
					struggles_json TEXT NOT NULL DEFAULT '{}',
					pending_json TEXT NOT NULL DEFAULT '',
					pending_at BIGINT NOT NULL DEFAULT 0,
					updated_at DATETIME NOT NULL
				)`},
				{"arcie_events", `CREATE TABLE arcie_events (
					user_id TEXT NOT NULL,
					screen TEXT NOT NULL,
					kind TEXT NOT NULL,
					case_slug TEXT NOT NULL DEFAULT '',
					created_at BIGINT NOT NULL
				)`},
				{"arcie_events index", `CREATE INDEX idx_arcie_events_created ON arcie_events (created_at)`},
				{"arcie_events user index", `CREATE INDEX idx_arcie_events_user ON arcie_events (user_id)`},
				{"arcie_lines", `CREATE TABLE arcie_lines (
					id TEXT PRIMARY KEY,
					cache_key TEXT NOT NULL,
					line TEXT NOT NULL,
					arms TEXT NOT NULL,
					face TEXT NOT NULL,
					created_at BIGINT NOT NULL
				)`},
				{"arcie_lines index", `CREATE INDEX idx_arcie_lines_key ON arcie_lines (cache_key)`},
			})
		},
	},
	{
		version:     26,
		description: "add_arena_machines",
		up: func(tx sqlExecer) error {
			// The computer running "whiparc arena connect", one per player.
			return execArenaDDL(tx, []arenaDDL{
				{"arena_machines", `CREATE TABLE arena_machines (
					user_id TEXT PRIMARY KEY,
					machine TEXT NOT NULL,
					os TEXT NOT NULL,
					seen_at BIGINT NOT NULL
				)`},
			})
		},
	},
}

// arenaDDL is one statement of an Arena migration.
type arenaDDL struct{ what, ddl string }

func execArenaDDL(tx sqlExecer, stmts []arenaDDL) error {
	for _, s := range stmts {
		ddl := s.ddl
		if t, ok := tx.(*dbTx); ok && t.backend == "postgres" {
			ddl = pgSchema(ddl)
		}
		if _, err := tx.Exec(ddl); err != nil {
			return fmt.Errorf("failed to create %s: %w", s.what, err)
		}
	}
	return nil
}

// schemaLockKey names the Postgres advisory lock held while the schema is set up.
const schemaLockKey = 0x57484950 // "WHIP"

// lockSchema waits until no other process is creating or migrating the schema,
// so two that start together cannot both create the same table. SQLite has one
// writer anyway.
func lockSchema(db *dbHandle) (func(), error) {
	if db.backend != "postgres" {
		return func() {}, nil
	}
	ctx := context.Background()
	conn, err := db.DB.Conn(ctx)
	if err != nil {
		return nil, err
	}
	if _, err := conn.ExecContext(ctx, "SELECT pg_advisory_lock($1)", schemaLockKey); err != nil {
		conn.Close()
		return nil, err
	}
	return func() {
		if _, err := conn.ExecContext(ctx, "SELECT pg_advisory_unlock($1)", schemaLockKey); err != nil {
			log.Printf("[DB] Failed to unlock the schema: %v", err)
		}
		conn.Close()
	}, nil
}

// runMigrations applies, in version order, any migration above not yet
// recorded in schema_migrations. Each migration runs in its own
// transaction: a failure rolls back that migration's own changes and stops
// startup (the caller treats a non-nil error as fatal) rather than leaving
// the schema half-migrated or silently skipping the rest.
func runMigrations(db *dbHandle) error {
	applied := make(map[int]bool)
	rows, err := db.Query("SELECT version FROM schema_migrations")
	if err != nil {
		return fmt.Errorf("failed to read schema_migrations: %w", err)
	}
	for rows.Next() {
		var v int
		if err := rows.Scan(&v); err != nil {
			rows.Close()
			return fmt.Errorf("failed to scan schema_migrations row: %w", err)
		}
		applied[v] = true
	}
	if err := rows.Err(); err != nil {
		return fmt.Errorf("failed to read schema_migrations: %w", err)
	}
	rows.Close()

	for _, m := range migrations {
		if applied[m.version] {
			continue
		}
		tx, err := db.Begin()
		if err != nil {
			return fmt.Errorf("migration %d (%s): failed to start transaction: %w", m.version, m.description, err)
		}
		if err := m.up(tx); err != nil {
			tx.Rollback()
			return fmt.Errorf("migration %d (%s): %w", m.version, m.description, err)
		}
		if _, err := tx.Exec("INSERT INTO schema_migrations (version, description) VALUES (?, ?)", m.version, m.description); err != nil {
			tx.Rollback()
			return fmt.Errorf("migration %d (%s): failed to record as applied: %w", m.version, m.description, err)
		}
		if err := tx.Commit(); err != nil {
			return fmt.Errorf("migration %d (%s): failed to commit: %w", m.version, m.description, err)
		}
		log.Printf("[DB] Applied migration %d: %s\n", m.version, m.description)
	}
	return nil
}
