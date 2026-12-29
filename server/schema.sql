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
