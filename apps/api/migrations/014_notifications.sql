ALTER TABLE users ADD COLUMN email_confirmed_at timestamptz;

CREATE TABLE notifications (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('document_expiring','contract_expiring','probation_expiring')),
  title text NOT NULL,
  body text NOT NULL,
  href text NOT NULL CHECK (href ~ '^/employees/[0-9a-f-]{36}$'),
  object_type text NOT NULL CHECK (object_type IN ('document','contract','probation')),
  object_id uuid NOT NULL,
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  threshold_days smallint NOT NULL CHECK (threshold_days IN (3,7,14,30,90)),
  due_on date NOT NULL,
  idempotency_key text NOT NULL,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id,idempotency_key)
);
CREATE INDEX notifications_user_created_idx ON notifications(user_id,created_at DESC,id DESC);
CREATE INDEX notifications_user_unread_idx ON notifications(user_id,created_at DESC) WHERE read_at IS NULL;

CREATE TABLE notification_email_outbox (
  id uuid PRIMARY KEY,
  notification_id uuid NOT NULL UNIQUE REFERENCES notifications(id) ON DELETE CASCADE,
  recipient_email text NOT NULL,
  subject text NOT NULL,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed')),
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notification_email_outbox_pending_idx
  ON notification_email_outbox(next_attempt_at,id) WHERE status='pending';
