-- One character sheet per player per server.
CREATE TABLE sheets (
  guild_id   TEXT NOT NULL,
  user_id    TEXT NOT NULL,
  data       TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (guild_id, user_id)
);

-- A session running in a channel: who the GM is, who joined, and the fight if one is on.
CREATE TABLE sessions (
  channel_id TEXT PRIMARY KEY,
  guild_id   TEXT NOT NULL,
  data       TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
