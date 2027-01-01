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
-- design_id: the module it is about.
CREATE TABLE IF NOT EXISTS reports (
  design_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  created INTEGER NOT NULL,
  UNIQUE (design_id, user_id)
);
-- item_id: the module it is about.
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
-- Earlier saves of a design. Only its owner sees them.
CREATE TABLE IF NOT EXISTS versions (
  id TEXT PRIMARY KEY,
  design_id TEXT NOT NULL,
  data BLOB NOT NULL,
  size INTEGER NOT NULL,
  updated INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS versions_design ON versions (design_id);
-- Each person's bench notes on a design or module: checklist, fuses, board. JSON.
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
-- the person. item: the module.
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
-- Modules: parts of harnesses and whole ones, each with an owner (server/library.js).
CREATE TABLE IF NOT EXISTS modules (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  fits TEXT NOT NULL,
  about TEXT NOT NULL,
  source TEXT NOT NULL,
  status TEXT NOT NULL,       -- how it was checked, in the owner's word
  visibility TEXT NOT NULL,   -- public or private
  origin TEXT NOT NULL,       -- stock or modified
  harness INTEGER NOT NULL DEFAULT 0, -- 1: it has a .tbh file, with a layout
  plugs INTEGER NOT NULL,
  pins INTEGER NOT NULL,
  words TEXT NOT NULL,        -- names and part numbers of its plugs, to search in
  revision INTEGER NOT NULL,
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  published INTEGER NOT NULL, -- when it was made public, 0 if never
  -- The oldest version others may see: the one it had when it was made public. Added 2026-12-31; on an older database first run
  -- ALTER TABLE modules ADD COLUMN shown_from INTEGER NOT NULL DEFAULT 1;
  shown_from INTEGER NOT NULL DEFAULT 1,
  notice TEXT NOT NULL DEFAULT '', -- why the moderator made it private
  -- Of a fork: the original (which can be gone), the version it last matched and that version's tag, and whether it differs from it.
  fork_of TEXT,
  fork_name TEXT,
  fork_author TEXT,
  fork_revision INTEGER,
  fork_origin TEXT,
  changed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS modules_user ON modules (user_id);
CREATE INDEX IF NOT EXISTS modules_fork ON modules (fork_of);
-- The versions of each module, the newest too. Version 0 of a fork is the original as it was when the fork last matched it.
CREATE TABLE IF NOT EXISTS module_versions (
  module_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  data TEXT NOT NULL,         -- JSON: {connectors, wires, splices, freeEnds, cables, ports}
  change TEXT NOT NULL,       -- what is new in it, in the owner's words
  updated INTEGER NOT NULL,
  size INTEGER NOT NULL,
  PRIMARY KEY (module_id, revision)
);
CREATE TABLE IF NOT EXISTS module_files (
  module_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  data BLOB NOT NULL,         -- the .tbh file
  PRIMARY KEY (module_id, revision)
);
-- The connectors of each module's newest version, for Find a connector.
CREATE TABLE IF NOT EXISTS module_connectors (
  module_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  label TEXT NOT NULL,
  code TEXT NOT NULL,         -- what the maker's own diagrams call it, such as X20008
  part_number TEXT NOT NULL,
  manufacturer TEXT NOT NULL,
  description TEXT NOT NULL,
  gender TEXT NOT NULL,
  pins TEXT NOT NULL,         -- JSON: [{label, circuit, wires, notes}]
  PRIMARY KEY (module_id, position)
);
-- Fixes suggested to a module from a fork of it. state: open, accepted or declined.
CREATE TABLE IF NOT EXISTS suggestions (
  id TEXT PRIMARY KEY,
  module_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  fork_id TEXT NOT NULL,
  fork_version INTEGER NOT NULL,
  revision INTEGER NOT NULL,  -- the original's version it was made for
  note TEXT NOT NULL,
  state TEXT NOT NULL,
  reply TEXT NOT NULL DEFAULT '',
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS suggestions_module ON suggestions (module_id);
-- Which modules of web/modules.js are in the table above, and a hash of each as it was put there.
CREATE TABLE IF NOT EXISTS stock (slug TEXT PRIMARY KEY, hash TEXT NOT NULL, about TEXT NOT NULL);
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
-- Corrections and additions for a module or a factory connector that wait for whoever put it there. data: JSON, for a module
-- what a later firmware adds ({name, source, pins, after}), for a connector the whole of it as it should be.
CREATE TABLE IF NOT EXISTS ideas (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  data TEXT NOT NULL,
  note TEXT NOT NULL,
  state TEXT NOT NULL,        -- open, accepted or declined
  reply TEXT NOT NULL DEFAULT '',
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ideas_item ON ideas (item_id);
-- Factory connectors: the plugs vehicles come with, one row for each, and what each is found on (server/factory.js).
CREATE TABLE IF NOT EXISTS factory (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,         -- what it plugs into
  code TEXT NOT NULL,         -- what the maker's diagrams call it
  part_number TEXT NOT NULL,
  manufacturer TEXT NOT NULL,
  gender TEXT NOT NULL,
  notes TEXT NOT NULL,
  face TEXT NOT NULL,         -- JSON: where the pins sit (web/faces.js), or empty
  pins TEXT NOT NULL,         -- JSON: [{label, circuit, base, stripe, size, notes}]
  pin_count INTEGER NOT NULL,
  known TEXT NOT NULL,        -- measured or manual
  source TEXT NOT NULL,
  safety INTEGER NOT NULL,    -- 1: airbags, belts or high voltage
  hidden INTEGER NOT NULL DEFAULT 0, -- 1: taken down by the moderator
  notice TEXT NOT NULL DEFAULT '',
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS factory_user ON factory (user_id);
CREATE TABLE IF NOT EXISTS factory_fits (
  item_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  make TEXT NOT NULL,
  model TEXT NOT NULL,
  year_from INTEGER NOT NULL,
  year_to INTEGER NOT NULL,
  engine TEXT NOT NULL,       -- empty: any
  trans TEXT NOT NULL,
  drive TEXT NOT NULL,        -- FWD, RWD, AWD, 4x4 or empty
  market TEXT NOT NULL,
  PRIMARY KEY (item_id, position)
);
CREATE INDEX IF NOT EXISTS factory_fits_car ON factory_fits (make, model);
