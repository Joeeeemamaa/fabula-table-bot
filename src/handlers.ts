import { ATTRS, ATTR_NAMES, cryptoRng, describeRoll, difficultyName, parsePair, rollCheck, succeeds, type Attr, type Rng, type Roll } from './rules';
import { builderTextToJson, clampTrack, fromBuilder, inCrisis, newSheet, parseClasses, type Sheet } from './sheet';
import { readPrompt } from './keywords';
import { customModal, defaultPanel, modalValues, panelCheck, panelTargets, PRESET_BY_ID, renderPanel, resultCard, type ResultRow } from './panel';
import type { Combatant, Session, Store } from './store';

// Turns one Discord interaction into one response. Pure apart from the store and the dice, so tests
// can drive it with a memory store and loaded dice.

export interface Ctx {
  store: Store;
  rng?: Rng;
  /** Fetches an uploaded file (Discord's CDN). */
  fetchText?: (url: string) => Promise<string>;
}

interface Option { name: string; type: number; value?: string | number | boolean; options?: Option[] }
export interface Interaction {
  type: number;
  guild_id?: string;
  channel_id?: string;
  member?: { user: { id: string; username: string; global_name?: string | null }; nick?: string | null; permissions?: string };
  user?: { id: string; username: string };
  data?: {
    name?: string;
    options?: Option[];
    resolved?: { attachments?: Record<string, { url: string; filename: string; size: number }> };
    /** Buttons, menus and modals */
    custom_id?: string;
    component_type?: number;
    values?: string[];
    components?: any[];
  };
}

export interface Response {
  type: number;
  data?: { content?: string; embeds?: Embed[]; flags?: number; allowed_mentions?: { parse: string[] }; components?: unknown[]; custom_id?: string; title?: string };
}
interface Embed { title?: string; description?: string; color?: number; fields?: { name: string; value: string; inline?: boolean }[]; footer?: { text: string } }

const MESSAGE = 4;
const UPDATE = 7;
const EPHEMERAL = 64;
const COLOR = { info: 0x5865f2, ok: 0x43a047, fail: 0xe53935, crit: 0xffb300, fumble: 0x6d1b1b, sheet: 0x7e57c2 };
const MANAGE_GUILD = 0x20n;

const reply = (data: Response['data'], ephemeral = false): Response => {
  const flags = (data?.flags ?? 0) | (ephemeral ? EPHEMERAL : 0);
  return { type: MESSAGE, data: { ...data, ...(flags ? { flags } : {}), allowed_mentions: { parse: [] } } };
};
const oops = (text: string) => reply({ content: `⚠️ ${text}` }, true);

function opt<T = string | number | boolean>(options: Option[] | undefined, name: string): T | undefined {
  return options?.find((o) => o.name === name)?.value as T | undefined;
}

const mention = (id: string) => (id.startsWith('npc:') ? id.slice(4) : `<@${id}>`);
const bar = (cur: number, max: number) => `${cur}/${max}`;

function rollColor(r: Roll, ok: boolean | null) {
  if (r.crit) return COLOR.crit;
  if (r.fumble) return COLOR.fumble;
  return ok === null ? COLOR.info : ok ? COLOR.ok : COLOR.fail;
}

function sheetEmbed(s: Sheet, ownerId: string): Embed {
  const attrs = ATTRS.map((a) => `**${a}** d${s.attrs[a]}`).join(' · ');
  const classes = s.classes.length ? s.classes.map((c) => `${c.name} ${c.level}`).join(', ') : '—';
  const crisis = inCrisis(s) ? ' · **in Crisis**' : '';
  return {
    title: `${s.name} · level ${s.level}`,
    description: `${mention(ownerId)}\n${attrs}`,
    color: COLOR.sheet,
    fields: [
      { name: 'HP', value: bar(s.cur.hp, s.max.hp) + crisis, inline: true },
      { name: 'MP', value: bar(s.cur.mp, s.max.mp), inline: true },
      { name: 'IP', value: bar(s.cur.ip, s.max.ip), inline: true },
      { name: 'Defense', value: String(s.def), inline: true },
      { name: 'Magic Defense', value: String(s.mdef), inline: true },
      { name: 'Fabula Points', value: String(s.fp), inline: true },
      { name: 'Classes', value: classes },
      ...(s.notes.length ? [{ name: 'Not counted', value: s.notes.join('\n') }] : []),
    ],
    footer: { text: { builder: 'Imported from Fabula Ultima Builder', discord: 'Built in Discord', quick: 'Quick sheet' }[s.source] },
  };
}

function rollLine(name: string, pair: [Attr, Attr], s: Sheet, bonus: number, dl: number | null, rng: Rng): { line: string; roll: Roll; ok: boolean | null } {
  const roll = rollCheck([s.attrs[pair[0]], s.attrs[pair[1]]], bonus, rng);
  const ok = dl === null ? null : succeeds(roll, dl);
  const verdict = ok === null ? '' : ok ? ' → ✅ success' : ' → ❌ failure';
  return { line: `**${name}** (${s.name}): ${describeRoll(roll)}${verdict}`, roll, ok };
}

/** Rolls one check for several players from their own sheets. */
async function rollGroup(store: Store, guild: string, ids: string[], pair: [Attr, Attr], dl: number, bonus: number, rng: Rng) {
  const lines: string[] = [];
  const short: string[] = [];
  const rows: ResultRow[] = [];
  let okCount = 0, crit = false, fumble = false;
  for (const id of ids) {
    const sheet = await store.getSheet(guild, id);
    if (!sheet) { lines.push(`${mention(id)}: no sheet in this server.`); rows.push({ mention: mention(id), sheet: null }); continue; }
    const r = rollLine(mention(id), pair, sheet, bonus, dl, rng);
    lines.push(r.line);
    rows.push({ mention: mention(id), sheet, roll: r.roll, ok: r.ok });
    short.push(`${sheet.name} ${r.roll.total} ${r.roll.crit ? '✨' : r.roll.fumble ? '💥' : r.ok ? '✅' : '❌'}`);
    if (r.ok) okCount++;
    crit ||= r.roll.crit;
    fumble ||= r.roll.fumble;
  }
  const summary = short.join(' · ');
  const color = crit ? COLOR.crit : fumble ? COLOR.fumble : okCount === ids.length ? COLOR.ok : okCount === 0 ? COLOR.fail : COLOR.info;
  return { lines, okCount, color, summary, rows };
}

const sessionButtons = () => [{
  type: 1,
  components: [
    { type: 2, style: 3, custom_id: 'session:join', label: 'Join', emoji: { name: '🙋' } },
    { type: 2, style: 2, custom_id: 'session:leave', label: 'Leave' },
    { type: 2, style: 1, custom_id: 'session:panel', label: 'GM panel', emoji: { name: '🎲' } },
  ],
}];

async function partySheets(store: Store, guild: string, ids: string[]) {
  const sheets: Record<string, Sheet> = {};
  for (const id of ids) { const sh = await store.getSheet(guild, id); if (sh) sheets[id] = sh; }
  return sheets;
}

export async function handle(i: Interaction, ctx: Ctx): Promise<Response> {
  if (i.type === 3 || i.type === 5) return handleComponent(i, ctx);
  if (i.type === 1) return { type: 1 }; // PING
  if (i.type !== 2 || !i.data) return oops('Unsupported interaction.');
  const rng = ctx.rng ?? cryptoRng;
  const guild = i.guild_id;
  const userId = i.member?.user.id ?? i.user?.id;
  if (!guild || !userId || !i.channel_id) return oops('Use me in a server channel: sheets are kept per server.');
  const displayName = i.member?.nick || i.member?.user.global_name || i.member?.user.username || 'Player';
  const isAdmin = i.member?.permissions ? (BigInt(i.member.permissions) & MANAGE_GUILD) !== 0n : false;
  const { store } = ctx;
  const [sub] = i.data.options ?? [];
  const subOpts = sub?.type === 1 ? sub.options : i.data.options;
  const channel = i.channel_id;

  const mySheet = () => store.getSheet(guild, userId);
  const needSheet = 'You have no sheet in this server yet. Make one with `/sheet create`, `/sheet quick` or `/sheet import`.';
  const session = () => store.getSession(channel);
  const isGm = (s: Session | null) => !!s && (s.gmId === userId || isAdmin);

  switch (i.data.name ?? '') {
    case 'help':
      return reply({
        embeds: [{
          title: 'Fabula Table Bot',
          color: COLOR.info,
          description: [
            '**Sheets** · `/sheet create` builds one, `/sheet quick` takes the key numbers, `/sheet import` reads a Fabula Ultima Builder file or share link. `/sheet show` and `/sheet set` to check and adjust.',
            '**Checks** · `/check dex+ins difficulty:10`. Doubles of 6+ are a critical success, double 1s a fumble.',
            '**Trackers** · `/hp -12`, `/mp -10`, `/ip -1`, `/fp -1`, `/rest`. Half HP or less puts you in Crisis.',
            '**Session mode** · the GM runs `/session start`, players `/session join`. Then the GM describes a moment with `/session roll` and the bot picks the Attributes from the words (jump → DEX+MIG, notice → INS+WLP…) and rolls for everyone from their own sheet.',
            '**Fights** · `/fight start` rolls initiative (DEX+INS) for every player, `/fight add` adds enemies, `/fight next` moves the turn.',
          ].join('\n\n'),
          footer: { text: 'Unofficial fan tool. Fabula Ultima is by Need Games; this bot uses its mechanics, never its text.' },
        }],
      }, true);

    case 'sheet': {
      switch (sub?.name) {
        case 'create': {
          const attrs = { DEX: opt(subOpts, 'dex'), INS: opt(subOpts, 'ins'), MIG: opt(subOpts, 'mig'), WLP: opt(subOpts, 'wlp') } as Record<Attr, 6 | 8 | 10 | 12>;
          const { classes, unknown } = parseClasses(String(opt(subOpts, 'classes') ?? ''));
          const sheet = newSheet({ name: String(opt(subOpts, 'name')), level: Number(opt(subOpts, 'level') ?? 5), attrs, classes, source: 'discord' });
          if (unknown.length) sheet.notes.push(`Classes not recognised: ${unknown.join(', ')}`);
          await store.putSheet(guild, userId, sheet);
          return reply({ content: 'Sheet saved.', embeds: [sheetEmbed(sheet, userId)] });
        }
        case 'quick': {
          const attrs = { DEX: opt(subOpts, 'dex'), INS: opt(subOpts, 'ins'), MIG: opt(subOpts, 'mig'), WLP: opt(subOpts, 'wlp') } as Record<Attr, 6 | 8 | 10 | 12>;
          const sheet = newSheet({ name: String(opt(subOpts, 'name')), level: Number(opt(subOpts, 'level') ?? 5), attrs, source: 'quick' });
          sheet.max = { hp: Number(opt(subOpts, 'hp')), mp: Number(opt(subOpts, 'mp')), ip: Number(opt(subOpts, 'ip') ?? 6) };
          sheet.cur = { ...sheet.max };
          for (const k of ['def', 'mdef', 'init'] as const) { const v = opt<number>(subOpts, k); if (v !== undefined) sheet[k] = v; }
          await store.putSheet(guild, userId, sheet);
          return reply({ content: 'Sheet saved.', embeds: [sheetEmbed(sheet, userId)] });
        }
        case 'import': {
          let text = opt<string>(subOpts, 'link');
          const fileId = opt<string>(subOpts, 'file');
          if (fileId) {
            const file = i.data.resolved?.attachments?.[fileId];
            if (!file) return oops('I could not read that file.');
            if (file.size > 1_000_000) return oops('That file is too big for a character (over 1 MB).');
            const host = new URL(file.url).hostname;
            if (!['cdn.discordapp.com', 'media.discordapp.net'].includes(host)) return oops('That file is not on Discord.');
            text = await (ctx.fetchText ?? (async (u) => (await fetch(u)).text()))(file.url);
          }
          if (!text) return oops('Attach the character file or paste the share link.');
          try {
            const sheet = fromBuilder(await builderTextToJson(text));
            await store.putSheet(guild, userId, sheet);
            return reply({ content: 'Imported from Fabula Ultima Builder.', embeds: [sheetEmbed(sheet, userId)] });
          } catch (e) {
            return oops(e instanceof Error && e.message ? e.message : 'That is not a builder character.');
          }
        }
        case 'set': {
          const sheet = await mySheet();
          if (!sheet) return oops(needSheet);
          for (const k of ['hp', 'mp', 'ip'] as const) {
            const v = opt<number>(subOpts, k);
            if (v !== undefined) { sheet.max[k] = v; sheet.cur[k] = Math.min(sheet.cur[k], v); }
          }
          for (const k of ['def', 'mdef', 'init'] as const) { const v = opt<number>(subOpts, k); if (v !== undefined) sheet[k] = v; }
          if (opt(subOpts, 'def') !== undefined) sheet.notes = sheet.notes.filter((n) => !n.startsWith('Defense'));
          await store.putSheet(guild, userId, sheet);
          return reply({ content: 'Sheet updated.', embeds: [sheetEmbed(sheet, userId)] }, true);
        }
        case 'show': {
          const who = opt<string>(subOpts, 'player') ?? userId;
          const sheet = await store.getSheet(guild, who);
          if (!sheet) return oops(who === userId ? needSheet : `${mention(who)} has no sheet in this server.`);
          return reply({ embeds: [sheetEmbed(sheet, who)] });
        }
        case 'delete': {
          const gone = await store.deleteSheet(guild, userId);
          return reply({ content: gone ? 'Your sheet in this server is deleted.' : 'You had no sheet here.' }, true);
        }
      }
      return oops('Unknown sheet command.');
    }

    case 'check': {
      const sheet = await mySheet();
      if (!sheet) return oops(needSheet);
      const pair = parsePair(String(opt(i.data.options, 'attributes')));
      if (!pair) return oops('Give two Attributes, like `dex+ins` or `mig mig` (DEX, INS, MIG, WLP).');
      const dl = opt<number>(i.data.options, 'difficulty') ?? null;
      const what = opt<string>(i.data.options, 'what');
      const r = rollLine(displayName, pair, sheet, Number(opt(i.data.options, 'bonus') ?? 0), dl, rng);
      return reply({
        embeds: [{
          title: `${pair[0]} + ${pair[1]}${dl ? ` vs ${difficultyName(dl)} (${dl})` : ''}`,
          description: (what ? `*${what.slice(0, 200)}*\n` : '') + r.line,
          color: rollColor(r.roll, r.ok),
        }],
      });
    }

    case 'hp': case 'mp': case 'ip': case 'fp': {
      const key = i.data.name as 'hp' | 'mp' | 'ip' | 'fp';
      const who = opt<string>(i.data.options, 'player') ?? userId;
      if (who !== userId && !isGm(await session()) && !isAdmin) return oops("Only this channel's GM can change someone else's sheet.");
      const sheet = await store.getSheet(guild, who);
      if (!sheet) return oops(who === userId ? needSheet : `${mention(who)} has no sheet in this server.`);
      const change = Number(opt(i.data.options, 'change'));
      const wasCrisis = inCrisis(sheet);
      if (key === 'fp') sheet.fp = Math.max(0, sheet.fp + change);
      else clampTrack(sheet, key, sheet.cur[key] + change);
      await store.putSheet(guild, who, sheet);
      const label = key.toUpperCase();
      const now = key === 'fp' ? String(sheet.fp) : bar(sheet.cur[key], sheet.max[key]);
      let extra = '';
      if (key === 'hp' && sheet.cur.hp === 0) extra = '\n💀 **0 HP**: they must Surrender or Sacrifice.';
      else if (key === 'hp' && inCrisis(sheet) && !wasCrisis) extra = '\n🩸 **In Crisis** (half HP or less).';
      else if (key === 'hp' && !inCrisis(sheet) && wasCrisis) extra = '\nOut of Crisis.';
      return reply({ content: `**${sheet.name}** ${label} ${change >= 0 ? '+' : ''}${change} → **${now}**${extra}` });
    }

    case 'rest': {
      const who = opt<string>(i.data.options, 'player') ?? userId;
      if (who !== userId && !isGm(await session()) && !isAdmin) return oops("Only this channel's GM can rest someone else.");
      const sheet = await store.getSheet(guild, who);
      if (!sheet) return oops(needSheet);
      sheet.cur.hp = sheet.max.hp;
      sheet.cur.mp = sheet.max.mp;
      await store.putSheet(guild, who, sheet);
      return reply({ content: `**${sheet.name}** rests: HP ${bar(sheet.cur.hp, sheet.max.hp)}, MP ${bar(sheet.cur.mp, sheet.max.mp)}.` });
    }

    case 'session': {
      const s = await session();
      switch (sub?.name) {
        case 'start': {
          if (s && !isGm(s)) return oops(`A session is already running here, with ${mention(s.gmId)} as GM.`);
          await store.putSession(channel, { guildId: guild, gmId: userId, players: s?.players ?? [], fight: null, panel: s?.panel });
          return reply({
            content: `🎲 **Session started.** ${mention(userId)} is the GM.\nPlayers: press **Join** (you need a sheet). GM: **GM panel** opens your roll panel.`,
            components: sessionButtons(),
          });
        }
        case 'join': {
          if (!s) return oops('No session in this channel. The GM starts one with `/session start`.');
          const sheet = await mySheet();
          if (!sheet) return oops(needSheet);
          if (!s.players.includes(userId)) s.players.push(userId);
          await store.putSession(channel, s);
          return reply({ content: `**${sheet.name}** (${mention(userId)}) joins the session.` });
        }
        case 'leave': {
          if (!s) return oops('No session in this channel.');
          s.players = s.players.filter((p) => p !== userId);
          await store.putSession(channel, s);
          return reply({ content: `${mention(userId)} leaves the session.` });
        }
        case 'roll': {
          if (!s) return oops('No session in this channel.');
          if (!isGm(s)) return oops('Only the GM describes what happens.');
          const prompt = String(opt(subOpts, 'prompt')).slice(0, 300);
          const reading = readPrompt(prompt);
          const override = opt<string>(subOpts, 'attributes');
          const pair = override ? parsePair(override) : reading.pair;
          if (!pair) return oops('Give two Attributes, like `dex+mig`.');
          const dl = opt<number>(subOpts, 'difficulty') ?? reading.dl ?? 10;
          const only = opt<string>(subOpts, 'player');
          const ids = only ? [only] : s.players;
          if (!ids.length) return oops('Nobody has joined yet: players use `/session join`.');
          const bonus = Number(opt(subOpts, 'bonus') ?? 0);
          const { color, rows } = await rollGroup(store, guild, ids, pair, dl, bonus, rng);
          s.lastPair = pair;
          await store.putSession(channel, s);
          const why = override ? 'chosen by the GM' : reading.matched ? `“${reading.matched}” → ${reading.label}` : `no keyword matched, so ${reading.label}`;
          const dlWhy = opt(subOpts, 'difficulty') !== undefined ? '' : reading.dlWord ? ` (from “${reading.dlWord}”)` : ' (default)';
          const preset = Object.values(PRESET_BY_ID).find((pr) => pr.pair[0] === pair[0] && pr.pair[1] === pair[1]);
          return reply(resultCard({
            emoji: preset?.emoji ?? '🎲', label: preset?.label ?? 'Check', pair, dl, bonus, rows, color, quote: prompt,
            note: `${ATTR_NAMES[pair[0]]} + ${ATTR_NAMES[pair[1]]}: ${why}. Difficulty${dlWhy}.`,
          }) as Response['data']);
        }
        case 'panel': {
          if (!s) return oops('No session in this channel.');
          if (!isGm(s)) return oops('Only the GM gets the roll panel.');
          return reply(renderPanel(s, await partySheets(store, guild, s.players)), true);
        }
        case 'status': {
          if (!s) return oops('No session in this channel.');
          const rows: string[] = [];
          for (const id of s.players) {
            const sheet = await store.getSheet(guild, id);
            rows.push(sheet ? `${mention(id)} **${sheet.name}** · HP ${bar(sheet.cur.hp, sheet.max.hp)}${inCrisis(sheet) ? ' 🩸' : ''} · MP ${bar(sheet.cur.mp, sheet.max.mp)} · FP ${sheet.fp}` : `${mention(id)} (no sheet)`);
          }
          return reply({ embeds: [{ title: 'Session', color: COLOR.info, description: `GM: ${mention(s.gmId)}\n\n${rows.join('\n') || 'No players yet.'}${s.fight ? `\n\n⚔️ Fight on, round ${s.fight.round}.` : ''}` }] });
        }
        case 'end': {
          if (!s) return oops('No session in this channel.');
          if (!isGm(s)) return oops('Only the GM ends the session.');
          await store.deleteSession(channel);
          return reply({ content: '🎲 **Session ended.** Sheets are kept.' });
        }
      }
      return oops('Unknown session command.');
    }

    case 'fight': {
      const s = await session();
      if (!s) return oops('Fights run inside a session: `/session start` first.');
      if (!isGm(s)) return oops('Only the GM runs the fight.');
      const orderText = (order: Combatant[], turn: number) => order.map((c, n) => `${n === turn ? '▶' : '　'} ${c.initiative} · ${mention(c.id)}${c.id.startsWith('npc:') ? '' : ''}`).join('\n');
      switch (sub?.name) {
        case 'start': {
          const order: Combatant[] = [];
          const lines: string[] = [];
          for (const id of s.players) {
            const sheet = await store.getSheet(guild, id);
            if (!sheet) continue;
            const roll = rollCheck([sheet.attrs.DEX, sheet.attrs.INS], sheet.init, rng);
            order.push({ id, name: sheet.name, initiative: roll.total });
            lines.push(`${mention(id)} (${sheet.name}): ${describeRoll(roll)}`);
          }
          if (!order.length) return oops('No players with sheets in the session.');
          order.sort((a, b) => b.initiative - a.initiative);
          s.fight = { order, turn: 0, round: 1 };
          await store.putSession(channel, s);
          return reply({ embeds: [{ title: '⚔️ Fight! Initiative (DEX + INS)', color: COLOR.fail, description: `${lines.join('\n')}\n\n**Round 1**\n${orderText(order, 0)}`, footer: { text: 'Add enemies with /fight add, then /fight next.' } }] });
        }
        case 'add': {
          if (!s.fight) return oops('Start the fight first: `/fight start`.');
          const name = String(opt(subOpts, 'name')).slice(0, 40);
          const current = s.fight.order[s.fight.turn];
          s.fight.order.push({ id: `npc:${name}`, name, initiative: Number(opt(subOpts, 'initiative')) });
          s.fight.order.sort((a, b) => b.initiative - a.initiative);
          s.fight.turn = Math.max(0, s.fight.order.indexOf(current));
          await store.putSession(channel, s);
          return reply({ embeds: [{ title: `Round ${s.fight.round}`, color: COLOR.fail, description: orderText(s.fight.order, s.fight.turn) }] });
        }
        case 'next': {
          if (!s.fight) return oops('No fight running.');
          s.fight.turn++;
          if (s.fight.turn >= s.fight.order.length) { s.fight.turn = 0; s.fight.round++; }
          await store.putSession(channel, s);
          const who = s.fight.order[s.fight.turn];
          return reply({ content: `⚔️ Round ${s.fight.round}: **${who.name}**${who.id.startsWith('npc:') ? '' : ` (${mention(who.id)})`}, your turn.`, embeds: [{ color: COLOR.fail, description: orderText(s.fight.order, s.fight.turn) }] });
        }
        case 'end': {
          s.fight = null;
          await store.putSession(channel, s);
          return reply({ content: '⚔️ **Fight over.**' });
        }
      }
      return oops('Unknown fight command.');
    }
  }
  return oops('Unknown command.');
}

// ─────────────────────────── buttons, menus and the custom-check popup ───────────────────────────

async function handleComponent(i: Interaction, ctx: Ctx): Promise<Response> {
  const rng = ctx.rng ?? cryptoRng;
  const { store } = ctx;
  const guild = i.guild_id, channel = i.channel_id;
  const userId = i.member?.user.id ?? i.user?.id;
  const id = i.data?.custom_id ?? '';
  if (!guild || !channel || !userId) return oops('Use me in a server channel.');
  const isAdmin = i.member?.permissions ? (BigInt(i.member.permissions) & MANAGE_GUILD) !== 0n : false;
  const s = await store.getSession(channel);
  if (!s) return oops('This session has ended. The GM can start a new one with `/session start`.');

  // Player buttons on the session message
  if (id === 'session:join') {
    const sheet = await store.getSheet(guild, userId);
    if (!sheet) return oops('Make a sheet first: `/sheet create`, `/sheet quick` or `/sheet import`.');
    if (s.players.includes(userId)) return oops(`You're already in, as **${sheet.name}**.`);
    s.players.push(userId);
    await store.putSession(channel, s);
    return reply({ content: `**${sheet.name}** (${mention(userId)}) joins the session.` });
  }
  if (id === 'session:leave') {
    if (!s.players.includes(userId)) return oops("You aren't in this session.");
    s.players = s.players.filter((p) => p !== userId);
    await store.putSession(channel, s);
    return reply({ content: `${mention(userId)} leaves the session.` });
  }

  // Everything else belongs to the GM
  if (s.gmId !== userId && !isAdmin) return oops('Only the GM can use the roll panel.');
  const panel = s.panel ?? defaultPanel();
  const names = () => partySheets(store, guild, s.players);
  const save = async () => { s.panel = panel; await store.putSession(channel, s); };
  const update = async (): Promise<Response> => ({ type: UPDATE, data: renderPanel(s, await names()) as Response['data'] });

  if (id === 'session:panel') {
    s.panel = panel;
    return reply(renderPanel(s, await names()), true);
  }
  if (id === 'panel:check' || id.startsWith('panel:check:')) {
    const v = id === 'panel:check' ? i.data?.values?.[0] ?? '' : id.slice('panel:check:'.length);
    if (v === 'custom') return customModal(panel) as Response;
    if (!PRESET_BY_ID[v]) return oops('Unknown check.');
    panel.check = v;
    await save();
    return update();
  }
  if (id === 'panel:custom') {
    const vals = modalValues(i.data?.components);
    const label = (vals.label?.[0] ?? '').trim().slice(0, 60) || 'Custom check';
    const a1 = vals.a1?.[0] as Attr, a2 = vals.a2?.[0] as Attr;
    if (!ATTRS.includes(a1) || !ATTRS.includes(a2)) return oops('Pick two Attributes.');
    panel.check = 'custom';
    panel.custom = { label, pair: [a1, a2] };
    await save();
    return update();
  }
  if (id === 'panel:players') {
    panel.players = (i.data?.values ?? []).filter((v) => s.players.includes(v));
    await save();
    return update();
  }
  if (id === 'panel:dl' || id.startsWith('panel:dl:')) {
    const dl = Number(id === 'panel:dl' ? i.data?.values?.[0] : id.slice('panel:dl:'.length));
    if ([7, 10, 13, 16].includes(dl)) panel.dl = dl;
    await save();
    return update();
  }
  if (id.startsWith('panel:toggle:')) {
    const who = id.slice('panel:toggle:'.length);
    if (!s.players.includes(who)) return update();
    const current = new Set(panelTargets(panel, s));
    if (current.has(who)) current.delete(who); else current.add(who);
    if (!current.size) return oops('At least one player rolls. Press **Everyone** to reset.');
    panel.players = current.size === s.players.length ? [] : s.players.filter((p) => current.has(p));
    await save();
    return update();
  }
  if (id === 'panel:all') {
    panel.players = [];
    await save();
    return update();
  }
  if (id.startsWith('panel:bonus:')) {
    panel.bonus = Math.max(-5, Math.min(5, panel.bonus + Number(id.slice('panel:bonus:'.length))));
    await save();
    return update();
  }
  if (id === 'panel:refresh') {
    await save();
    return update();
  }
  if (id === 'panel:roll') {
    const targets = panelTargets(panel, s);
    if (!targets.length) return oops('Nobody has joined yet.');
    const check = panelCheck(panel);
    const { color, summary, rows } = await rollGroup(store, guild, targets, check.pair, panel.dl, panel.bonus, rng);
    s.lastPair = check.pair;
    panel.last = `${check.label}: ${summary}`.slice(0, 300);
    await save();
    return reply(resultCard({
      emoji: PRESET_BY_ID[panel.check]?.emoji ?? '✏️', label: check.label, pair: check.pair, dl: panel.dl, bonus: panel.bonus, rows, color,
    }) as Response['data']);
  }
  return oops('That button is from an older version of the bot.');
}
