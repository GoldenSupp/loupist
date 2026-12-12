-- The host allocates opaque IDs. Matching content never assigns an ID.
CREATE TABLE asset_identity (
  host TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  identity_digest TEXT NOT NULL,
  PRIMARY KEY (host, asset_id)
) STRICT;

CREATE TABLE asset_source (
  scope TEXT NOT NULL,
  host TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  witness TEXT NOT NULL,
  original TEXT NOT NULL,
  principal TEXT NOT NULL,
  recorded_us INTEGER NOT NULL,
  PRIMARY KEY (scope, asset_id),
  UNIQUE (scope, witness),
  FOREIGN KEY (host, asset_id) REFERENCES asset_identity
) STRICT;

CREATE TABLE identity_review (
  scope TEXT NOT NULL,
  first_id TEXT NOT NULL,
  second_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  recorded_us INTEGER NOT NULL,
  original TEXT NOT NULL,
  principal TEXT NOT NULL,
  request_digest TEXT NOT NULL,
  witness TEXT NOT NULL,
  PRIMARY KEY (scope, first_id, second_id, revision),
  UNIQUE (scope, witness),
  FOREIGN KEY (scope, first_id) REFERENCES asset_source,
  FOREIGN KEY (scope, second_id) REFERENCES asset_source,
  CHECK (first_id < second_id)
) STRICT;

CREATE TABLE observation (
  scope TEXT NOT NULL,
  stream TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  asset_id TEXT NOT NULL,
  recorded_us INTEGER NOT NULL,
  witness TEXT NOT NULL,
  original TEXT NOT NULL,
  principal TEXT NOT NULL,
  request_digest TEXT NOT NULL,
  PRIMARY KEY (scope, stream, revision),
  UNIQUE (scope, witness),
  FOREIGN KEY (scope, asset_id) REFERENCES asset_source
) STRICT;

PRAGMA user_version = 2;
