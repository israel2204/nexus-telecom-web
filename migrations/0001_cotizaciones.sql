CREATE TABLE IF NOT EXISTS requests (
  id TEXT PRIMARY KEY,
  submission_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  name TEXT NOT NULL,
  company TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  service TEXT NOT NULL,
  location TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','review','sent','approved','rejected')),
  version INTEGER NOT NULL DEFAULT 0,
  changed_by TEXT NOT NULL DEFAULT '',
  changed_at TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS requests_date ON requests (created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS quotes (
  request_id TEXT PRIMARY KEY REFERENCES requests(id),
  number TEXT NOT NULL UNIQUE,
  issued TEXT NOT NULL,
  expires TEXT NOT NULL,
  terms TEXT NOT NULL,
  notes TEXT NOT NULL,
  items TEXT NOT NULL,
  discount INTEGER NOT NULL,
  tax INTEGER NOT NULL,
  subtotal INTEGER NOT NULL,
  discount_total INTEGER NOT NULL,
  tax_total INTEGER NOT NULL,
  total INTEGER NOT NULL,
  changed_at TEXT NOT NULL,
  changed_by TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS history (
  id INTEGER PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES requests(id),
  at TEXT NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS history_request ON history (request_id, id DESC);

CREATE TRIGGER IF NOT EXISTS request_created AFTER INSERT ON requests
BEGIN
  INSERT INTO history(request_id, at, actor, action, detail)
  VALUES (NEW.id, NEW.created_at, 'Formulario público', 'created', '');
END;

CREATE TRIGGER IF NOT EXISTS request_status AFTER UPDATE OF status ON requests
WHEN OLD.status <> NEW.status
BEGIN
  INSERT INTO history(request_id, at, actor, action, detail)
  VALUES (NEW.id, NEW.changed_at, NEW.changed_by, 'status', NEW.status);
END;

CREATE TRIGGER IF NOT EXISTS quote_created AFTER INSERT ON quotes
BEGIN
  INSERT INTO history(request_id, at, actor, action, detail)
  VALUES (NEW.request_id, NEW.changed_at, NEW.changed_by, 'quote', NEW.number);
END;

CREATE TRIGGER IF NOT EXISTS quote_changed AFTER UPDATE ON quotes
BEGIN
  INSERT INTO history(request_id, at, actor, action, detail)
  VALUES (NEW.request_id, NEW.changed_at, NEW.changed_by, 'quote_update', NEW.number);
END;

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  verifier TEXT NOT NULL,
  expires INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS rate_limits (
  scope TEXT NOT NULL,
  bucket INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (scope, bucket)
);
