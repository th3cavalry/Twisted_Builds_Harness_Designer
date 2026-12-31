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
  code TEXT NOT NULL DEFAULT '', -- what the maker's own diagrams call it, such as X20008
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
-- When the GitHub account was made (or the first sign-in here, where the provider does not say).
CREATE TABLE IF NOT EXISTS account_ages (user_id TEXT PRIMARY KEY, since INTEGER NOT NULL);

-- Reading pictures of pin tables (server/ai.js).
-- One row, id 1: {open, perPerson, perDay, line}. Missing = closed.
CREATE TABLE IF NOT EXISTS ai_settings (id INTEGER PRIMARY KEY, data TEXT NOT NULL);
-- The machines that do the reading. Only a hash of each key is kept.
CREATE TABLE IF NOT EXISTS ai_readers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  last_seen INTEGER NOT NULL DEFAULT 0
);
-- state: waiting, working, done, failed. The picture is erased when the reading is finished.
CREATE TABLE IF NOT EXISTS ai_jobs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  who TEXT NOT NULL,          -- provider:provider_id
  own INTEGER NOT NULL,       -- 1: the moderator's, read even while closed
  parent TEXT,                -- the page a close-up belongs to
  hint TEXT NOT NULL,
  image BLOB,
  type TEXT NOT NULL,
  state TEXT NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL,
  started INTEGER,
  seconds INTEGER,
  result TEXT,
  error TEXT,
  model TEXT,
  prompt INTEGER
);
CREATE INDEX IF NOT EXISTS ai_jobs_state ON ai_jobs (state, created);
CREATE INDEX IF NOT EXISTS ai_jobs_user ON ai_jobs (user_id);
-- What was read lately, for the limits. Outlives a deleted account for two days, so deleting
-- and signing up again does not reset them.
CREATE TABLE IF NOT EXISTS ai_usage (
  job_id TEXT PRIMARY KEY,
  who TEXT NOT NULL,
  name TEXT NOT NULL,
  area INTEGER NOT NULL,
  at INTEGER NOT NULL,
  refund TEXT                 -- 'failed' or 'bad': does not count for the person
);
CREATE INDEX IF NOT EXISTS ai_usage_who ON ai_usage (who, at);
CREATE TABLE IF NOT EXISTS ai_blocked (who TEXT PRIMARY KEY, name TEXT NOT NULL);
-- Which version of the Terms each person agreed to last, and when.
CREATE TABLE IF NOT EXISTS agreements (user_id TEXT PRIMARY KEY, version TEXT NOT NULL, at INTEGER NOT NULL);
-- What was taken down after a copyright notice (server/notices.js). who: provider and account id, so that it stays with
-- the person. item: the design or block.
CREATE TABLE IF NOT EXISTS takedowns (
  id TEXT PRIMARY KEY,
  who TEXT NOT NULL,
  person TEXT NOT NULL,       -- their display name at the time
  item TEXT NOT NULL,
  name TEXT NOT NULL,
  reason TEXT NOT NULL,
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS takedowns_who ON takedowns (who);
-- Reusable parts of harnesses: an engine, a gearbox, a power box. state: private, pending, approved or declined.
CREATE TABLE IF NOT EXISTS blocks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  fits TEXT NOT NULL,
  note TEXT NOT NULL,
  source TEXT NOT NULL,
  status TEXT NOT NULL,
  plugs INTEGER NOT NULL,
  pins INTEGER NOT NULL,
  data TEXT NOT NULL,         -- JSON: {connectors, wires, splices, freeEnds, ports}
  revision INTEGER NOT NULL DEFAULT 1,
  updated INTEGER NOT NULL,
  state TEXT NOT NULL,
  reply TEXT NOT NULL DEFAULT '', -- the moderator's, when declined
  change TEXT NOT NULL DEFAULT '', -- what is new in this revision, in the author's words
  next TEXT,                       -- a newer version of an approved block, waiting for the moderator
  next_change TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS blocks_user ON blocks (user_id);
-- Earlier versions of blocks, to tell what changed since the one a harness uses.
CREATE TABLE IF NOT EXISTS block_versions (
  block_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (block_id, revision)
);
-- What went wrong on the site (server/errors.js). One row for each different problem, with no names, addresses or
-- harnesses. fixed: the version it was marked fixed in; it opens again if a later one has it.
CREATE TABLE IF NOT EXISTS errors (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,       -- page or server
  message TEXT NOT NULL,
  place TEXT NOT NULL,      -- the first lines of the stack
  page TEXT NOT NULL,
  version TEXT NOT NULL,
  browser TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 1,
  first INTEGER NOT NULL,
  last INTEGER NOT NULL,
  fixed TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS errors_last ON errors (last);
