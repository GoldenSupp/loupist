-- Private additions share the host ID namespace, never the scope's published originals.
CREATE TABLE asset_record (
  scope TEXT NOT NULL,
  viewer TEXT NOT NULL,
  host TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  level TEXT,
  revision INTEGER NOT NULL CHECK (revision > 0),
  recorded_us INTEGER NOT NULL,
  original TEXT NOT NULL,
  witness TEXT NOT NULL,
  provider_evidence TEXT,
  lookup_digest TEXT,
  principal TEXT NOT NULL,
  request_id TEXT NOT NULL,
  request_digest TEXT NOT NULL,
  PRIMARY KEY (scope, viewer, request_id),
  UNIQUE (scope, viewer, witness),
  FOREIGN KEY (scope, viewer) REFERENCES scope_access,
  FOREIGN KEY (host, asset_id) REFERENCES asset_identity,
  CHECK ((kind IN ('local', 'alias') AND level IS NULL AND revision = 1
          AND provider_evidence IS NULL AND lookup_digest IS NOT NULL)
      OR (kind = 'figi' AND level IS NOT NULL))
) STRICT;

CREATE UNIQUE INDEX local_asset_id ON asset_record(host, asset_id) WHERE kind = 'local';
CREATE UNIQUE INDEX figi_revision ON asset_record(scope, viewer, asset_id, level, revision)
  WHERE kind = 'figi';
CREATE INDEX asset_lookup ON asset_record(scope, viewer, lookup_digest, kind, level);
CREATE INDEX asset_records_by_id ON asset_record(scope, viewer, asset_id, kind);

PRAGMA user_version = 3;
