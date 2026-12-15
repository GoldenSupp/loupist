CREATE TABLE scope_access (
  scope TEXT NOT NULL,
  viewer TEXT NOT NULL,
  epoch INTEGER NOT NULL,
  enabled INTEGER NOT NULL,
  PRIMARY KEY (scope, viewer)
) STRICT;

CREATE TABLE binding (
  scope TEXT NOT NULL,
  route TEXT NOT NULL,
  generation INTEGER NOT NULL,
  source TEXT,
  PRIMARY KEY (scope, route)
) STRICT;

CREATE TABLE route_access (
  scope TEXT NOT NULL,
  route TEXT NOT NULL,
  viewer TEXT NOT NULL,
  generation INTEGER NOT NULL,
  scope_epoch INTEGER NOT NULL,
  epoch INTEGER NOT NULL,
  enabled INTEGER NOT NULL,
  PRIMARY KEY (scope, route, viewer),
  FOREIGN KEY (scope, route) REFERENCES binding (scope, route),
  FOREIGN KEY (scope, viewer) REFERENCES scope_access (scope, viewer)
) STRICT;

-- The key encodes host, verified source, object, revision and representation only.
CREATE TABLE passage (
  object_key TEXT PRIMARY KEY,
  digest TEXT NOT NULL,
  payload BLOB
) STRICT;

CREATE TABLE acquisition (
  scope TEXT NOT NULL,
  route TEXT NOT NULL,
  viewer TEXT NOT NULL,
  epoch INTEGER NOT NULL,
  object_key TEXT NOT NULL REFERENCES passage,
  PRIMARY KEY (scope, route, viewer, epoch, object_key),
  FOREIGN KEY (scope, route, viewer) REFERENCES route_access (scope, route, viewer)
) STRICT;

CREATE TABLE draft (
  scope TEXT NOT NULL,
  audience TEXT NOT NULL,
  id TEXT NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (scope, audience, id)
) STRICT;

CREATE TABLE confirmation (
  scope TEXT NOT NULL,
  audience TEXT NOT NULL,
  id TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  PRIMARY KEY (scope, audience, id),
  FOREIGN KEY (scope, audience, id) REFERENCES draft ON DELETE CASCADE
) STRICT;

-- An immutable revision is also the ordered change for this scope.
CREATE TABLE config (
  scope TEXT NOT NULL,
  revision INTEGER NOT NULL,
  parent INTEGER NOT NULL,
  document TEXT NOT NULL,
  rollback_from INTEGER,
  preview_hash TEXT NOT NULL,
  approved_by TEXT NOT NULL,
  request_id TEXT NOT NULL,
  PRIMARY KEY (scope, revision),
  CHECK (revision = parent + 1)
) STRICT;

CREATE TABLE receipt (
  scope TEXT NOT NULL,
  request_id TEXT NOT NULL,
  principal TEXT NOT NULL,
  epoch INTEGER NOT NULL,
  pins TEXT NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (scope, principal, request_id)
) STRICT;

PRAGMA user_version = 1;
