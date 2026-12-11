import { ATTRS, DICE, type Attr, type Die } from './rules';
import { CLASSES, CLASS_BY_ID, type ClassInfo } from './classes';

// A player's character as the bot keeps it: just what rolls and trackers need.

export interface SheetClass {
  id: string;
  name: string;
  level: number;
  /** For classes whose free benefit is "+5 HP or +5 MP". */
  choice?: 'hp' | 'mp';
}

export interface Sheet {
  name: string;
  level: number;
  attrs: Record<Attr, Die>;
  classes: SheetClass[];
  max: { hp: number; mp: number; ip: number };
  cur: { hp: number; mp: number; ip: number };
  def: number;
  mdef: number;
  /** Initiative modifier. */
  init: number;
  fp: number;
  /** Where it came from, and anything the bot could not count (equipment, special effects...). */
  source: 'builder' | 'discord' | 'quick';
  notes: string[];
}

export const isDie = (n: unknown): n is Die => DICE.includes(n as Die);

/** Max HP/MP/IP from level, Might, Willpower and the classes' free benefits. */
export function deriveMax(level: number, attrs: Record<Attr, Die>, classes: SheetClass[], extra = { hp: 0, mp: 0, ip: 0 }) {
  let hp = level + 5 * attrs.MIG + extra.hp;
  let mp = level + 5 * attrs.WLP + extra.mp;
  let ip = 6 + extra.ip;
  for (const c of classes) {
    const info = CLASS_BY_ID[c.id];
    if (!info || c.level < 1) continue;
    hp += info.hp ?? 0;
    mp += info.mp ?? 0;
    ip += info.ip ?? 0;
    if (info.hpOrMp) c.choice === 'mp' ? (mp += info.hpOrMp) : (hp += info.hpOrMp);
  }
  return { hp, mp, ip };
}

export function newSheet(input: { name: string; level: number; attrs: Record<Attr, Die>; classes?: SheetClass[]; source: Sheet['source'] }): Sheet {
  const classes = input.classes ?? [];
  const max = deriveMax(input.level, input.attrs, classes);
  return {
    name: input.name.trim().slice(0, 60) || 'Unnamed hero',
    level: input.level,
    attrs: input.attrs,
    classes,
    max,
    cur: { ...max },
    def: input.attrs.DEX,
    mdef: input.attrs.INS,
    init: 0,
    fp: 3,
    source: input.source,
    notes: [],
  };
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');

/** A class from what a player typed: its id, name or one of its other names ("Black Knight"). */
export function findClass(text: string): ClassInfo | null {
  const t = norm(text);
  if (!t) return null;
  return CLASSES.find((c) => norm(c.id) === t || norm(c.name) === t || c.aka.some((a) => norm(a) === t)) ?? null;
}

/** "Darkblade 2, Entropist 1, Tinkerer 3 mp" → classes, plus the parts it couldn't read. */
export function parseClasses(text: string): { classes: SheetClass[]; unknown: string[] } {
  const classes: SheetClass[] = [];
  const unknown: string[] = [];
  for (const raw of text.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean)) {
    const m = /^(.*?)\s*(\d+)?\s*(hp|mp)?$/i.exec(raw)!;
    const info = findClass(m[1]);
    if (!info) { unknown.push(raw); continue; }
    const level = Math.min(10, Math.max(1, Number(m[2] ?? 1)));
    const choice = m[3]?.toLowerCase() as 'hp' | 'mp' | undefined;
    classes.push({ id: info.id, name: info.name, level, ...(info.hpOrMp ? { choice: choice ?? 'hp' } : {}) });
  }
  return { classes, unknown };
}

// ─────────────────────────── Import from Fabula Ultima Builder ───────────────────────────

async function inflate(bytes: Uint8Array): Promise<string> {
  const out = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new TextDecoder().decode(await new Response(out).arrayBuffer());
}

function fromBase64Url(text: string): Uint8Array {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
}

/** The builder's share link (…#share=CODE), the bare code, or the exported .json text. */
export async function builderTextToJson(text: string): Promise<unknown> {
  const t = text.trim();
  if (t.startsWith('{')) return JSON.parse(t);
  const i = t.indexOf('#share=');
  const code = i >= 0 ? t.slice(i + 7) : t;
  if (!/^[\w-]+$/.test(code)) throw new Error('That is not a builder share link or character file.');
  return JSON.parse(await inflate(fromBase64Url(code)));
}

/** A builder character → bot sheet. Counts level, Attributes (with level 20/40 increases), class
 *  benefits and the common HP/MP bonuses; equipment and rarer effects are listed in notes. */
export function fromBuilder(data: unknown): Sheet {
  const c = data as Record<string, any>;
  if (!c || typeof c !== 'object' || !c.base || !Array.isArray(c.classes)) throw new Error('That file is not a Fabula Ultima Builder character.');
  const attrs = {} as Record<Attr, Die>;
  for (const a of ATTRS) {
    if (!isDie(c.base[a])) throw new Error(`The character's ${a} die is missing.`);
    attrs[a] = c.base[a];
  }
  for (const a of (Array.isArray(c.bumps) ? c.bumps : []) as Attr[]) if (ATTRS.includes(a)) attrs[a] = Math.min(12, attrs[a] + 2) as Die;
  const level = Math.max(1, Math.min(60, Number(c.level) || 1));
  const classes: SheetClass[] = [];
  const notes: string[] = [];
  let fortress = 0, focused = 0;
  for (const e of c.classes) {
    const info = CLASS_BY_ID[e?.classId];
    if (!info) { notes.push(`Unknown class "${e?.classId}" skipped.`); continue; }
    classes.push({ id: info.id, name: info.name, level: Number(e.level) || 1, ...(info.hpOrMp ? { choice: e.benefitChoice === 'mp' ? 'mp' : 'hp' } : {}) });
    fortress += Number(e.skills?.fortress) || 0;
    focused += Number(e.skills?.focused) || 0;
  }
  const heroics = new Set((Array.isArray(c.heroics) ? c.heroics : []).map((h: any) => h?.id));
  const big = level >= 40 ? 20 : 10;
  const extra = {
    hp: 3 * fortress + (heroics.has('extra-hp') ? big : 0) + (c.settings?.higherHp ? 10 : 0),
    mp: 3 * focused + (heroics.has('extra-mp') ? big : 0),
    ip: heroics.has('extra-ip') ? 4 : 0,
  };
  const max = deriveMax(level, attrs, classes, extra);
  if (c.equipment && (c.equipment.armor || c.equipment.offHand || c.equipment.accessory)) notes.push('Defense from armor and shields is not counted: set it with /sheet set.');
  if (c.quirk || c.techno?.enabled) notes.push('Quirk and Technosphere bonuses are not counted.');
  const cur = { ...max };
  if (c.play && typeof c.play === 'object') {
    for (const k of ['hp', 'mp', 'ip'] as const) if (Number.isFinite(c.play[k])) cur[k] = Math.min(max[k], Number(c.play[k]));
  }
  return {
    name: String(c.name || 'Unnamed hero').slice(0, 60),
    level,
    attrs,
    classes,
    max,
    cur,
    def: attrs.DEX,
    mdef: attrs.INS,
    init: 0,
    fp: Number.isFinite(c.play?.fabula) ? Number(c.play.fabula) : 3,
    source: 'builder',
    notes,
  };
}

/** In Crisis at half max HP or less (rounded down), as the rules have it. */
export const inCrisis = (s: Sheet) => s.cur.hp <= Math.floor(s.max.hp / 2);

export function clampTrack(s: Sheet, key: 'hp' | 'mp' | 'ip', value: number) {
  s.cur[key] = Math.max(0, Math.min(s.max[key], Math.round(value)));
}
