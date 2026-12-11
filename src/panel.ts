import { ATTRS, ATTR_NAMES, DIFFICULTIES, difficultyName, type Attr } from './rules';
import type { PanelState, Session } from './store';
import type { Sheet } from './sheet';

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

/** A five-step text bar, e.g. ▰▰▰▱▱ */
export function meter(cur: number, max: number): string {
  const n = max > 0 ? Math.max(0, Math.min(5, Math.round((cur / max) * 5))) : 0;
  return '▰'.repeat(n) + '▱'.repeat(5 - n);
}

/** Up to this many players get their own toggle button; more use a menu. */
export const MAX_PLAYER_BUTTONS = 5;

/**
 * The panel message: party rows (HP, MP, Crisis, rolls or skips) in the embed, then a button board:
 * two rows of checks, one of Difficulty, one of players, and Roll with the bonus buttons.
 */
export function renderPanel(s: Session, sheets: Record<string, Sheet>) {
  const p = s.panel ?? defaultPanel();
  const check = panelCheck(p);
  const targets = panelTargets(p, s);
  const everyone = targets.length === s.players.length;
  const nameOf = (id: string) => sheets[id]?.name ?? 'Player (no sheet)';
  const bonus = p.bonus ? ` · bonus ${p.bonus > 0 ? '+' : ''}${p.bonus}` : '';
  const who = s.players.length ? (everyone ? `everyone (${targets.length})` : targets.map(nameOf).join(', ')) : 'nobody yet';

  const party = s.players.map((id) => {
    const sh = sheets[id];
    const rolls = targets.includes(id) ? '🎲' : '💤';
    if (!sh) return `${rolls} **Player** · no sheet`;
    const cls = sh.classes.slice(0, 2).map((c) => `${c.name} ${c.level}`).join(', ');
    const crisis = sh.max.hp > 0 && sh.cur.hp <= Math.floor(sh.max.hp / 2) ? (sh.cur.hp === 0 ? ' 💀' : ' 🩸') : '';
    return `${rolls} **${sh.name}**${cls ? ` · ${cls}` : ''}\n` +
      `　HP \`${meter(sh.cur.hp, sh.max.hp)}\` ${sh.cur.hp}/${sh.max.hp}${crisis} · MP \`${meter(sh.cur.mp, sh.max.mp)}\` ${sh.cur.mp}/${sh.max.mp}`;
  });

  const checkBtn = (pr: Preset) => btn(`panel:check:${pr.id}`, pr.label, p.check === pr.id, { emoji: { name: pr.emoji } });
  const customLabel = p.check === 'custom' && p.custom ? p.custom.label.slice(0, 30) : 'Custom…';
  const rows: unknown[] = [
    { type: 1, components: PRESETS.slice(0, 5).map(checkBtn) },
    { type: 1, components: [...PRESETS.slice(5).map(checkBtn), btn('panel:check:custom', customLabel, p.check === 'custom', { emoji: { name: '✏️' } })] },
    { type: 1, components: DIFFICULTIES.map((d) => btn(`panel:dl:${d.dl}`, `${d.name} ${d.dl}`, p.dl === d.dl)) },
  ];
  if (s.players.length && s.players.length <= MAX_PLAYER_BUTTONS) {
    rows.push({ type: 1, components: s.players.map((id) => btn(`panel:toggle:${id}`, nameOf(id).slice(0, 40), targets.includes(id))) });
  } else if (s.players.length) {
    rows.push({ type: 1, components: [{ type: 3, custom_id: 'panel:players', placeholder: 'Everyone rolls (or pick players)', min_values: 0, max_values: Math.min(25, s.players.length), options: s.players.slice(0, 25).map((id) => ({ label: nameOf(id).slice(0, 100), value: id, default: p.players.includes(id) })) }] });
  }
  rows.push({
    type: 1,
    components: [
      { type: 2, style: BUTTON.success, custom_id: 'panel:roll', label: 'Roll', emoji: { name: '🎲' } },
      btn('panel:bonus:-1', 'Bonus −1'),
      btn('panel:bonus:+1', 'Bonus +1'),
      btn('panel:all', 'Everyone', false),
      btn('panel:refresh', 'Refresh', false, { emoji: { name: '↻' } }),
    ],
  });

  return {
    embeds: [{
      title: `🎲 ${check.label} · ${check.pair[0]} + ${check.pair[1]} vs ${difficultyName(p.dl)} (${p.dl})${bonus}`,
      color: 0x5865f2,
      description: [
        `for **${who}**`,
        '',
        party.join('\n') || '*Nobody has joined yet: players press **Join** on the session message.*',
        ...(p.last ? ['', `Last roll: ${p.last}`] : []),
      ].join('\n'),
      footer: { text: `${s.fight ? `⚔️ Round ${s.fight.round} · ` : ''}Only you see this panel. Results are posted for everyone.` },
    }],
    components: rows,
  };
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
