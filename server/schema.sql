-- SPDX-License-Identifier: GPL-3.0-or-later
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  name TEXT NOT NULL,
  created INTEGER NOT NULL,
  UNIQUE (provider, provider_id)
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS designs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  data BLOB NOT NULL,
  size INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  UNIQUE (user_id, name)
);
-- A design is private unless it has a row here.
CREATE TABLE IF NOT EXISTS shares (
  design_id TEXT PRIMARY KEY,
  vehicle TEXT NOT NULL,
  engine TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL,
  published INTEGER NOT NULL
);
-- Who a copied design came from. Kept when the original is deleted.
CREATE TABLE IF NOT EXISTS credits (
  design_id TEXT PRIMARY KEY,
  author TEXT NOT NULL,
  source_name TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS reports (
  design_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  created INTEGER NOT NULL,
  UNIQUE (design_id, user_id)
);
-- Factory harness templates. Each row is a frozen copy, so later saves by the author change
-- nothing until a new submission is approved. state: pending, approved or declined.
CREATE TABLE IF NOT EXISTS factory (
  id TEXT PRIMARY KEY,
  design_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  make TEXT NOT NULL,
  model TEXT NOT NULL,
  chassis TEXT NOT NULL,
  engine TEXT NOT NULL,
  years TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL,
  based_on TEXT,
  based_on_author TEXT,
  data BLOB NOT NULL,
  size INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  state TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS factory_design ON factory (design_id);
-- item_id is a shared design's designs.id or a template's factory.id.
CREATE TABLE IF NOT EXISTS votes (
  item_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  value INTEGER NOT NULL,
  PRIMARY KEY (item_id, user_id)
);
CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  place TEXT NOT NULL,
  text TEXT NOT NULL,
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS comments_item ON comments (item_id);
-- The connectors of each factory template, for searching. Written when it is submitted.
CREATE TABLE IF NOT EXISTS factory_connectors (
  factory_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  label TEXT NOT NULL,
  part_number TEXT NOT NULL,
  manufacturer TEXT NOT NULL,
  description TEXT NOT NULL,
  gender TEXT NOT NULL,
  pins TEXT NOT NULL, -- JSON: [{label, circuit, wires, notes}]
  PRIMARY KEY (factory_id, position)
);
-- Earlier saves of a design. Only its owner sees them.
CREATE TABLE IF NOT EXISTS versions (
  id TEXT PRIMARY KEY,
  design_id TEXT NOT NULL,
  data BLOB NOT NULL,
  size INTEGER NOT NULL,
  updated INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS versions_design ON versions (design_id);
-- Each person's bench notes on a design or template: checklist, fuses, board. JSON.
CREATE TABLE IF NOT EXISTS bench (
  user_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (user_id, item_id)
);
