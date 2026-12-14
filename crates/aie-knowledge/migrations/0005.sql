ALTER TABLE passage ADD COLUMN origin_taint_json TEXT NOT NULL DEFAULT '["custom_connection"]';
ALTER TABLE passage ADD COLUMN authority_rank INTEGER NOT NULL DEFAULT 10 CHECK(authority_rank IN (10,15,20,30,40,50));
ALTER TABLE observation ADD COLUMN origin_taint_json TEXT NOT NULL DEFAULT '["custom_connection"]';
ALTER TABLE observation ADD COLUMN authority_rank INTEGER NOT NULL DEFAULT 10 CHECK(authority_rank IN (10,15,20,30,40,50));

CREATE TABLE world_head (
  destination TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  viewer TEXT NOT NULL,
  view TEXT NOT NULL CHECK(view IN ('world','lens')),
  epoch INTEGER NOT NULL,
  config_revision INTEGER NOT NULL,
  seq INTEGER NOT NULL DEFAULT 0,
  generation INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY(scope,viewer) REFERENCES scope_access
) STRICT;

CREATE TABLE journal_import (
  destination TEXT PRIMARY KEY REFERENCES world_head,
  source_digest TEXT NOT NULL,
  source_body BLOB NOT NULL,
  imported_seq INTEGER NOT NULL
) STRICT;

CREATE TABLE world_revision (
  destination TEXT NOT NULL REFERENCES world_head,
  seq INTEGER NOT NULL,
  revision TEXT NOT NULL,
  predecessor TEXT,
  withdrawn INTEGER NOT NULL,
  body TEXT NOT NULL,
  checksum TEXT NOT NULL,
  origin_taint_json TEXT NOT NULL,
  authority_rank INTEGER NOT NULL,
  PRIMARY KEY(destination,seq),
  UNIQUE(destination,revision),
  FOREIGN KEY(destination,predecessor) REFERENCES world_revision(destination,revision)
) STRICT;

CREATE TABLE world_node (
  destination TEXT NOT NULL,
  seq INTEGER NOT NULL,
  endpoint INTEGER NOT NULL CHECK(endpoint IN (0,1)),
  label TEXT NOT NULL,
  PRIMARY KEY(destination,seq,endpoint),
  FOREIGN KEY(destination,seq) REFERENCES world_revision
) STRICT;

CREATE TABLE world_edge (
  destination TEXT NOT NULL,
  seq INTEGER NOT NULL,
  relation TEXT NOT NULL,
  origin_taint_json TEXT NOT NULL,
  authority_rank INTEGER NOT NULL,
  PRIMARY KEY(destination,seq),
  FOREIGN KEY(destination,seq) REFERENCES world_revision
) STRICT;

CREATE TABLE world_pin (
  destination TEXT NOT NULL,
  seq INTEGER NOT NULL,
  pin TEXT NOT NULL,
  PRIMARY KEY(destination,seq),
  FOREIGN KEY(destination,seq) REFERENCES world_revision
) STRICT;

CREATE TABLE lens_parent (
  destination TEXT NOT NULL,
  seq INTEGER NOT NULL,
  parent TEXT NOT NULL,
  PRIMARY KEY(destination,seq,parent),
  FOREIGN KEY(destination,seq) REFERENCES world_revision,
  FOREIGN KEY(destination,parent) REFERENCES world_revision(destination,revision)
) STRICT;

CREATE TABLE world_receipt (
  destination TEXT NOT NULL REFERENCES world_head,
  request TEXT NOT NULL,
  fingerprint TEXT,
  seq INTEGER,
  PRIMARY KEY(destination,request),
  FOREIGN KEY(destination,seq) REFERENCES world_revision
) STRICT;

CREATE TABLE world_event (
  cursor INTEGER PRIMARY KEY,
  destination TEXT NOT NULL,
  seq INTEGER NOT NULL,
  UNIQUE(destination,seq),
  FOREIGN KEY(destination,seq) REFERENCES world_revision
) STRICT;
PRAGMA user_version = 5;
