CREATE TABLE personnel_audit_events (
  id bigserial PRIMARY KEY,
  draft_id uuid NOT NULL REFERENCES personnel_change_drafts(id),
  actor_id uuid NOT NULL REFERENCES users(id),
  event_type text NOT NULL CHECK (event_type IN ('draft_created', 'name_birth_match_confirmed')),
  created_at timestamptz NOT NULL DEFAULT now()
);
