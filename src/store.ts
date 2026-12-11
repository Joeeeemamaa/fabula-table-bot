import type { Sheet } from './sheet';
import type { Attr } from './rules';

// Storage: D1 in production, a Map in tests. Rows hold JSON so the shape can grow without migrations.

export interface Combatant {
  /** Discord user id for a player, "npc:<name>" for someone the GM added. */
  id: string;
  name: string;
  initiative: number;
}

export interface Fight {
  order: Combatant[];
  turn: number;
  round: number;
}

/** What the GM has picked in the roll panel. */
export interface PanelState {
  /** A preset id ("athletics"…) or "custom". */
  check: string;
  /** For a custom check: what the GM typed and the pair they picked. */
  custom?: { label: string; pair: [Attr, Attr] };
  /** Player ids to roll for; empty means everyone in the session. */
  players: string[];
  dl: number;
  bonus: number;
  /** One-line summary of the last roll, shown on the panel. */
  last?: string;
}

export interface Session {
  guildId: string;
  gmId: string;
  players: string[];
  fight: Fight | null;
  /** Last pair the GM's prompt picked, shown in /session status. */
  lastPair?: [Attr, Attr];
  panel?: PanelState;
}

export interface Store {
  getSheet(guildId: string, userId: string): Promise<Sheet | null>;
  putSheet(guildId: string, userId: string, sheet: Sheet): Promise<void>;
  deleteSheet(guildId: string, userId: string): Promise<boolean>;
  getSession(channelId: string): Promise<Session | null>;
  putSession(channelId: string, session: Session): Promise<void>;
  deleteSession(channelId: string): Promise<void>;
}

export function d1Store(db: D1Database): Store {
  return {
    async getSheet(g, u) {
      const row = await db.prepare('SELECT data FROM sheets WHERE guild_id = ? AND user_id = ?').bind(g, u).first<{ data: string }>();
      return row ? (JSON.parse(row.data) as Sheet) : null;
    },
    async putSheet(g, u, sheet) {
      await db
        .prepare('INSERT INTO sheets (guild_id, user_id, data, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(guild_id, user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at')
        .bind(g, u, JSON.stringify(sheet), Date.now())
        .run();
    },
    async deleteSheet(g, u) {
      const r = await db.prepare('DELETE FROM sheets WHERE guild_id = ? AND user_id = ?').bind(g, u).run();
      return (r.meta.changes ?? 0) > 0;
    },
    async getSession(ch) {
      const row = await db.prepare('SELECT data FROM sessions WHERE channel_id = ?').bind(ch).first<{ data: string }>();
      return row ? (JSON.parse(row.data) as Session) : null;
    },
    async putSession(ch, s) {
      await db
        .prepare('INSERT INTO sessions (channel_id, guild_id, data, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(channel_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at')
        .bind(ch, s.guildId, JSON.stringify(s), Date.now())
        .run();
    },
    async deleteSession(ch) {
      await db.prepare('DELETE FROM sessions WHERE channel_id = ?').bind(ch).run();
    },
  };
}

export function memoryStore(): Store & { sheets: Map<string, Sheet>; sessions: Map<string, Session> } {
  const sheets = new Map<string, Sheet>();
  const sessions = new Map<string, Session>();
  const clone = <T>(v: T): T => structuredClone(v);
  return {
    sheets,
    sessions,
    async getSheet(g, u) { const s = sheets.get(`${g}:${u}`); return s ? clone(s) : null; },
    async putSheet(g, u, s) { sheets.set(`${g}:${u}`, clone(s)); },
    async deleteSheet(g, u) { return sheets.delete(`${g}:${u}`); },
    async getSession(ch) { const s = sessions.get(ch); return s ? clone(s) : null; },
    async putSession(ch, s) { sessions.set(ch, clone(s)); },
    async deleteSession(ch) { sessions.delete(ch); },
  };
}
