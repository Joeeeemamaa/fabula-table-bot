import { ATTRS, ATTR_NAMES, DIFFICULTIES, difficultyName, type Attr } from './rules';
import type { PanelState, Session } from './store';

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

/** The panel message: a summary embed and four rows of controls. */
export function renderPanel(s: Session, names: Record<string, string>) {
  const p = s.panel ?? defaultPanel();
  const check = panelCheck(p);
  const targets = panelTargets(p, s);
  const everyone = targets.length === s.players.length;
  const bonus = p.bonus ? ` · bonus ${p.bonus > 0 ? '+' : ''}${p.bonus}` : '';
  const who = s.players.length ? (everyone ? `everyone (${targets.length})` : targets.map((id) => names[id] ?? 'Player').join(', ')) : 'nobody yet';

  const checkOptions = [
    ...PRESETS.map((pr) => ({ label: `${pr.label} · ${pr.pair[0]} + ${pr.pair[1]}`, value: pr.id, description: pr.hint, emoji: { name: pr.emoji }, default: p.check === pr.id })),
    {
      label: p.check === 'custom' && p.custom ? `Custom: ${p.custom.label} · ${p.custom.pair.join(' + ')}` : 'Custom check…',
      value: 'custom',
      description: 'Name it and pick any two Attributes',
      emoji: { name: '✏️' },
      default: p.check === 'custom',
    },
  ];
  const playerOptions = s.players.slice(0, 25).map((id) => ({ label: names[id] ?? 'Player (no sheet)', value: id, default: p.players.includes(id) }));

  const components: unknown[] = [
    { type: 1, components: [{ type: 3, custom_id: 'panel:check', placeholder: 'Which check?', options: checkOptions }] },
  ];
  if (playerOptions.length) {
    components.push({ type: 1, components: [{ type: 3, custom_id: 'panel:players', placeholder: 'Everyone rolls (or pick players)', min_values: 0, max_values: playerOptions.length, options: playerOptions }] });
  }
  components.push(
    { type: 1, components: [{ type: 3, custom_id: 'panel:dl', options: DIFFICULTIES.map((d) => ({ label: `${d.name} (${d.dl})`, value: String(d.dl), default: p.dl === d.dl })) }] },
    {
      type: 1,
      components: [
        { type: 2, style: BUTTON.success, custom_id: 'panel:roll', label: 'Roll', emoji: { name: '🎲' }, disabled: !s.players.length },
        { type: 2, style: BUTTON.secondary, custom_id: 'panel:bonus:-1', label: 'Bonus −1' },
        { type: 2, style: BUTTON.secondary, custom_id: 'panel:bonus:+1', label: 'Bonus +1' },
        { type: 2, style: BUTTON.secondary, custom_id: 'panel:refresh', label: 'Refresh players', emoji: { name: '↻' } },
      ],
    },
  );

  return {
    embeds: [{
      title: '🎲 GM roll panel',
      color: 0x5865f2,
      description: [
        `**${check.label}** · ${ATTR_NAMES[check.pair[0]]} + ${ATTR_NAMES[check.pair[1]]}`,
        `vs **${difficultyName(p.dl)} (${p.dl})**${bonus}`,
        `for **${who}**`,
      ].join('\n'),
      footer: { text: 'Only you see this panel. Results are posted for everyone.' },
    }],
    components,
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
