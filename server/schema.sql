-- WCVS entitlements — one row per paid checkout.
-- token is the only thing the browser holds (HttpOnly cookie);
-- session_id is unique so a replayed webhook cannot mint a
-- second entitlement, and payment_intent lets a refund revoke.

CREATE TABLE IF NOT EXISTS entitlements (
  token          TEXT PRIMARY KEY,
  session_id     TEXT NOT NULL UNIQUE,
  email          TEXT,
  payment_intent TEXT,
  amount_total   INTEGER,
  status         TEXT NOT NULL DEFAULT 'active',
  created_at     TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_entitlements_payment_intent
  ON entitlements (payment_intent);
