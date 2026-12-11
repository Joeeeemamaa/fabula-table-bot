import { ATTRS, ATTR_NAMES, DIFFICULTIES, difficultyName, type Attr } from './rules';
import type { PanelState, Session } from './store';
import type { Sheet } from './sheet';
import type { Roll } from './rules';

// The GM's roll panel: a message only the GM sees, with menus for the check, the players and the
// Difficulty, and a Roll button. Made for voice games: the GM talks, then picks instead of typing.

export interface Preset { id: string; label: string; pair: [Attr, Attr]; hint: string; emoji: string }

export const PRESETS: Preset[] = [
  { id: 'athletics', label: 'Athletics', pair: ['DEX', 'MIG'], hint: 'Jump, climb, swim, run, grapple', emoji: '🏃' },
  { id: 'precision', label: 'Precision', pair: ['DEX', 'INS'], hint: 'Sneak, aim, pick a lock, dodge, steal', emoji: '🎯' },
  { id: 'awareness', label: 'Awareness', pair: ['INS', 'WLP'], hint: 'Notice, search, read someone, persuade', emoji: '👁️' },
  { id: 'knowledge', label: 'Knowledge', pair: ['INS', 'INS'], hint: 'Recall, study, decipher, identify', emoji: '📜' },
  { id: 'strength', label: 'Strength', pair: ['MIG', 'MIG'], hint: 'Lift, push, break, force open', emoji: '💪' },
  { id: 'endurance', label: 'Endurance', pair: ['MIG', 'WLP'], hint: 'Resist poison or cold, endure, intimidate', emoji: '🛡️' },
  { id: 'resolve', label: 'Resolve', pair: ['WLP', 'WLP'], hint: 'Resist fear or charm, keep focus', emoji: '🔥' },
  { id: 'composure', label: 'Composure', pair: ['DEX', 'WLP'], hint: 'Ride, drive, perform under pressure', emoji: '🎭' },
];
export const PRESET_BY_ID: Record<string, Preset> = Object.fromEntries(PRESETS.map((p) => [p.id, p]));

export const defaultPanel = (): PanelState => ({ check: 'athletics', players: [], dl: 10, bonus: 0 });

/** The check the panel would roll now: its name and Attribute pair. */
export function panelCheck(p: PanelState): { label: string; pair: [Attr, Attr] } {
  if (p.check === 'custom' && p.custom) return p.custom;
  const preset = PRESET_BY_ID[p.check] ?? PRESETS[0];
  return { label: preset.label, pair: preset.pair };
}

/** The players the panel would roll for: the picked ones still in the session, else everyone. */
export function panelTargets(p: PanelState, s: Session): string[] {
  const picked = p.players.filter((id) => s.players.includes(id));
  return picked.length ? picked : s.players;
}

const BUTTON = { primary: 1, secondary: 2, success: 3, danger: 4 };
const btn = (custom_id: string, label: string, on = false, extra: Record<string, unknown> = {}) =>
  ({ type: 2, style: on ? BUTTON.primary : BUTTON.secondary, custom_id, label, ...extra });

// Components V2 parts (the message needs flag IS_COMPONENTS_V2).
export const COMPONENTS_V2 = 1 << 15;
const text = (content: string) => ({ type: 10, content });
const divider = () => ({ type: 14, divider: true, spacing: 1 });
const row = (components: unknown[]) => ({ type: 1, components });
const box = (accent: number, components: unknown[]) => ({ type: 17, accent_color: accent, components });

/** The JRPG look: gold menu edge, ▸ cursor, monospace stat lines. */
export const GOLD = 0xc9a227;

/** A five-step text bar, e.g. ▰▰▰▱▱ */
export function meter(cur: number, max: number): string {
  const n = max > 0 ? Math.max(0, Math.min(5, Math.round((cur / max) * 5))) : 0;
  return '▰'.repeat(n) + '▱'.repeat(5 - n);
}

/** Up to this many players get their own row with a Rolls/Skips button (Discord allows 40 parts per message). */
export const MAX_PLAYER_ROWS = 4;

const pad = (t: string, n: number) => (t.length > n ? t.slice(0, n) : t.padEnd(n));
const crisisMark = (sh: Sheet) => (sh.max.hp > 0 && sh.cur.hp === 0 ? ' 💀' : sh.max.hp > 0 && sh.cur.hp <= Math.floor(sh.max.hp / 2) ? ' 🩸' : '');

function statLine(sh: Sheet | undefined, rolls: boolean): string {
  const cursor = rolls ? '▸' : ' ';
  if (!sh) return `\`${cursor} ${pad('PLAYER', 8)} no sheet\``;
  const cls = sh.classes.slice(0, 2).map((c) => `${c.name} ${c.level}`).join(', ');
  return `\`${cursor} ${pad(sh.name.toUpperCase(), 8)} Lv${pad(String(sh.level), 2)} HP ${meter(sh.cur.hp, sh.max.hp)} ${pad(`${sh.cur.hp}/${sh.max.hp}`, 7)} MP ${meter(sh.cur.mp, sh.max.mp)} ${sh.cur.mp}/${sh.max.mp}\`${crisisMark(sh)}` +
    (cls ? `\n-# ${cls}` : '');
}

/** The GM panel as a battle menu: party block, the current check, then the button board. */
export function renderPanel(s: Session, sheets: Record<string, Sheet>) {
  const p = s.panel ?? defaultPanel();
  const check = panelCheck(p);
  const preset = PRESET_BY_ID[p.check];
  const targets = panelTargets(p, s);
  const everyone = targets.length === s.players.length;
  const nameOf = (id: string) => sheets[id]?.name ?? 'Player (no sheet)';
  const who = s.players.length ? (everyone ? `everyone (${targets.length})` : targets.map(nameOf).join(', ')) : 'nobody yet';

  const parts: unknown[] = [
    text(`## ⚔️ Party${s.fight ? ` · Round ${s.fight.round}` : ''}\n-# GM panel · only you see this · results are posted for everyone`),
    divider(),
  ];

  if (!s.players.length) {
    parts.push(text('*Nobody has joined yet. Players press **Join** on the session message.*'));
  } else if (s.players.length <= MAX_PLAYER_ROWS) {
    for (const id of s.players) {
      const rolls = targets.includes(id);
      parts.push({
        type: 9,
        components: [text(statLine(sheets[id], rolls))],
        accessory: btn(`panel:toggle:${id}`, rolls ? 'Rolls' : 'Skips', rolls, { emoji: { name: rolls ? '🎲' : '💤' } }),
      });
    }
  } else {
    parts.push(text(s.players.map((id) => statLine(sheets[id], targets.includes(id))).join('\n')));
    parts.push(row([{ type: 3, custom_id: 'panel:players', placeholder: 'Everyone rolls (or pick players)', min_values: 0, max_values: Math.min(25, s.players.length), options: s.players.slice(0, 25).map((id) => ({ label: nameOf(id).slice(0, 100), value: id, default: p.players.includes(id) })) }]));
  }

  const bonus = p.bonus ? `  BONUS ${p.bonus > 0 ? '+' : ''}${p.bonus}` : '';
  parts.push(
    divider(),
    text(`${preset?.emoji ?? '✏️'} \`▸ ${check.label.toUpperCase()}  ${check.pair[0]}+${check.pair[1]}  vs ${difficultyName(p.dl).toUpperCase()} ${p.dl}${bonus}\`\n-# for ${who}${p.last ? ` · last: ${p.last}` : ''}`),
  );

  const checkBtn = (pr: Preset) => btn(`panel:check:${pr.id}`, pr.label, p.check === pr.id, { emoji: { name: pr.emoji } });
  const customLabel = p.check === 'custom' && p.custom ? p.custom.label.slice(0, 30) : 'Custom…';
  parts.push(
    row(PRESETS.slice(0, 5).map(checkBtn)),
    row([...PRESETS.slice(5).map(checkBtn), btn('panel:check:custom', customLabel, p.check === 'custom', { emoji: { name: '✏️' } })]),
    row([
      ...DIFFICULTIES.map((d) => btn(`panel:dl:${d.dl}`, `${d.name} ${d.dl}`, p.dl === d.dl)),
      { type: 2, style: BUTTON.success, custom_id: 'panel:roll', label: 'Roll', emoji: { name: '🎲' } },
    ]),
    row([btn('panel:bonus:-1', 'Bonus −1'), btn('panel:bonus:+1', 'Bonus +1'), btn('panel:all', 'Everyone'), btn('panel:refresh', 'Refresh', false, { emoji: { name: '🔄' } })]),
  );

  return { flags: COMPONENTS_V2, components: [box(GOLD, parts)] };
}

export interface ResultRow { mention: string; sheet: Sheet | null; roll?: Roll; ok?: boolean | null }

/** The roll results in the same battle-menu style; the edge color tells the outcome at a glance. */
export function resultCard(o: { emoji: string; label: string; pair: [Attr, Attr]; dl: number; bonus: number; rows: ResultRow[]; color: number; quote?: string; note?: string }) {
  const okCount = o.rows.filter((r) => r.ok).length;
  const lines = o.rows.map((r) => {
    if (!r.sheet || !r.roll) return `\`  ${pad('?', 8)} no sheet in this server\` ${r.mention}`;
    const x = r.roll;
    const mods = x.bonus ? ` ${x.bonus > 0 ? '+' : '−'}${Math.abs(x.bonus)}` : '';
    const sum = `d${x.dice[0]} ${pad(String(x.values[0]), 2)}+ d${x.dice[1]} ${pad(String(x.values[1]), 2)}${mods} = ${pad(String(x.total), 2)}`;
    const verdict = x.crit ? '✨ **critical success**' : x.fumble ? '💥 **fumble**' : r.ok ? '✅ success' : '❌ failure';
    return `\`▸ ${pad(r.sheet.name.toUpperCase(), 8)} ${sum}\` ${verdict} · ${r.mention}`;
  });
  const bonus = o.bonus ? ` · bonus ${o.bonus > 0 ? '+' : ''}${o.bonus}` : '';
  const parts: unknown[] = [
    text(`## ${o.emoji} ${o.label} · ${o.pair[0]} + ${o.pair[1]}\n-# vs ${difficultyName(o.dl)} (${o.dl})${bonus}`),
  ];
  if (o.quote) parts.push(text(`> ${o.quote.replace(/\n/g, ' ')}`));
  parts.push(divider(), text(lines.join('\n') || 'Nobody rolled.'), divider(), text(`-# ${okCount}/${o.rows.length} succeed${o.note ? ` · ${o.note}` : ''}`));
  return { flags: COMPONENTS_V2, components: [box(o.color, parts)] };
}

/** The popup for a custom check: a name and two Attribute menus. */
export function customModal(p: PanelState) {
  const attrMenu = (id: string, label: string, current: Attr) => ({
    type: 18,
    label,
    component: {
      type: 3,
      custom_id: id,
      options: ATTRS.map((a) => ({ label: `${ATTR_NAMES[a]} (${a})`, value: a, default: a === current })),
    },
  });
  const cur = p.custom ?? { label: '', pair: ['DEX', 'WLP'] as [Attr, Attr] };
  return {
    type: 9,
    data: {
      custom_id: 'panel:custom',
      title: 'Custom check',
      components: [
        { type: 18, label: 'What are they doing?', component: { type: 4, custom_id: 'label', style: 1, max_length: 60, placeholder: 'e.g. Calm the frightened horses', value: cur.label || undefined, required: true } },
        attrMenu('a1', 'First Attribute', cur.pair[0]),
        attrMenu('a2', 'Second Attribute', cur.pair[1]),
      ],
    },
  };
}

interface ModalPart { type?: number; custom_id?: string; value?: string; values?: string[]; component?: ModalPart; components?: ModalPart[] }

/** Every input of a submitted modal by custom_id, whether Discord wraps them in Labels or Action Rows. */
export function modalValues(parts: ModalPart[] = []): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const walk = (c: ModalPart) => {
    if (c.custom_id) out[c.custom_id] = c.values ?? (c.value !== undefined ? [c.value] : []);
    if (c.component) walk(c.component);
    c.components?.forEach(walk);
  };
  parts.forEach(walk);
  return out;
}
