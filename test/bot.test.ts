import { describe, expect, it } from 'vitest';
import { makeRoll, parsePair, rollCheck, succeeds, type Rng } from '../src/rules';
import { readPrompt, keywordMatches } from '../src/keywords';
import { builderTextToJson, fromBuilder, parseClasses, newSheet } from '../src/sheet';
import { handle, type Interaction } from '../src/handlers';
import { memoryStore } from '../src/store';
import worker from '../src/index';

// Dice that land on the given faces in order (value - 1, as rng returns 0-based).
const loaded = (...faces: number[]): Rng => {
  let i = 0;
  return () => faces[i++ % faces.length] - 1;
};

describe('rules', () => {
  it('crit on equal dice of 6+, fumble on double 1', () => {
    expect(makeRoll([8, 8], [6, 6], 0).crit).toBe(true);
    expect(makeRoll([8, 8], [5, 5], 0).crit).toBe(false);
    expect(makeRoll([8, 8], [1, 1], 0).fumble).toBe(true);
  });
  it('crits always succeed and fumbles always fail', () => {
    expect(succeeds(makeRoll([6, 6], [6, 6], 0), 16)).toBe(true);
    expect(succeeds(makeRoll([6, 6], [1, 1], 20), 7)).toBe(false);
    expect(succeeds(makeRoll([8, 6], [5, 4], 1), 10)).toBe(true);
    expect(succeeds(makeRoll([8, 6], [5, 3], 1), 10)).toBe(false);
  });
  it('rolls stay on the die', () => {
    for (let n = 0; n < 2000; n++) {
      const r = rollCheck([6, 12]);
      expect(r.values[0]).toBeGreaterThanOrEqual(1);
      expect(r.values[0]).toBeLessThanOrEqual(6);
      expect(r.values[1]).toBeLessThanOrEqual(12);
    }
  });
  it('reads attribute pairs', () => {
    expect(parsePair('dex+ins')).toEqual(['DEX', 'INS']);
    expect(parsePair('Might Willpower')).toEqual(['MIG', 'WLP']);
    expect(parsePair('dex')).toBeNull();
    expect(parsePair('dex+str')).toBeNull();
  });
});

describe('keyword rules', () => {
  it('picks the pair from the first keyword in the prompt', () => {
    expect(readPrompt('The bridge collapses, jump for the ledge!').pair).toEqual(['DEX', 'MIG']);
    expect(readPrompt('You notice a glint, then climb').pair).toEqual(['INS', 'WLP']);
    expect(readPrompt('Lift the portcullis').pair).toEqual(['MIG', 'MIG']);
    expect(readPrompt('Le pont s’effondre, sautez !').pair).toEqual(['DEX', 'MIG']);
    expect(readPrompt('Déchiffrez les runes').pair).toEqual(['INS', 'INS']);
  });
  it('short keywords only match real inflections', () => {
    expect(keywordMatches('runes', 'run')).toBe(false);
    expect(keywordMatches('running', 'run')).toBe(true);
    expect(readPrompt('Ancient runes glow').matched).toBeNull();
  });
  it('reads the difficulty from words, else none', () => {
    expect(readPrompt('A dangerous climb').dl).toBe(13);
    expect(readPrompt('An easy jump').dl).toBe(7);
    expect(readPrompt('Jump').dl).toBeNull();
    expect(readPrompt('Le pont s’effondre').dl).toBe(13);
  });
  it('falls back to awareness when nothing matches', () => {
    const r = readPrompt('Something happens');
    expect(r.pair).toEqual(['INS', 'WLP']);
    expect(r.matched).toBeNull();
  });
});

const builderChar = {
  version: 9, id: 'c1', name: 'Kael', level: 5,
  base: { DEX: 8, INS: 6, MIG: 10, WLP: 8 }, bumps: [],
  classes: [
    { classId: 'darkblade', level: 2, skills: {} },
    { classId: 'entropist', level: 1, skills: {} },
    { classId: 'weaponmaster', level: 2, skills: {} },
  ],
  heroics: [], equipment: { mainHand: null, offHand: null, armor: '' }, settings: {},
  play: { hp: 40, mp: 50, ip: 6, fabula: 2 },
};

describe('sheets', () => {
  it('derives HP/MP/IP like the builder', () => {
    const s = fromBuilder(builderChar);
    // Builder sample Black Knight: HP 65, MP 50, IP 6
    expect(s.max).toEqual({ hp: 65, mp: 50, ip: 6 });
    expect(s.cur.hp).toBe(40);
    expect(s.fp).toBe(2);
    expect(s.def).toBe(8);
    expect(s.mdef).toBe(6);
  });
  it('counts level 20/40 attribute increases', () => {
    expect(fromBuilder({ ...builderChar, bumps: ['DEX'] }).attrs.DEX).toBe(10);
  });
  it('reads the builder share link', async () => {
    const json = new TextEncoder().encode(JSON.stringify(builderChar));
    const zipped = new Uint8Array(await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    let bin = '';
    zipped.forEach((b) => (bin += String.fromCharCode(b)));
    const code = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const parsed = await builderTextToJson(`https://example.test/#share=${code}`);
    expect(fromBuilder(parsed).name).toBe('Kael');
  });
  it('rejects things that are not characters', async () => {
    expect(() => fromBuilder({ hello: 1 })).toThrow();
    await expect(builderTextToJson('not a link!')).rejects.toThrow();
  });
  it('parses class lists, including other names', () => {
    const { classes, unknown } = parseClasses('Black Knight 2, Entropist, Wayfarer 3, Plumber 1');
    expect(classes.map((c) => [c.id, c.level])).toEqual([['darkblade', 2], ['entropist', 1], ['wayfarer', 3]]);
    expect(unknown).toEqual(['Plumber 1']);
  });
});

// ─────────────────────────── commands ───────────────────────────

let seq = 0;
function cmd(user: string, name: string, options: any[] = [], extra: Partial<Interaction> = {}): Interaction {
  seq++;
  return {
    type: 2, guild_id: 'g1', channel_id: 'ch1',
    member: { user: { id: user, username: user }, permissions: '0' },
    data: { name, options },
    ...extra,
  };
}
const sub = (name: string, options: any[] = []) => [{ type: 1, name, options }];
const o = (name: string, value: any) => ({ name, type: 3, value });
const text = (r: any) => JSON.stringify(r.data);

async function withSheets() {
  const store = memoryStore();
  await handle(cmd('gm', 'session', sub('start')), { store });
  for (const [u, n, dex, mig] of [['p1', 'Aria', 10, 6], ['p2', 'Bram', 6, 10]] as const) {
    await handle(cmd(u, 'sheet', sub('create', [o('name', n), o('dex', dex), o('ins', 8), o('mig', mig), o('wlp', 8), o('classes', 'Wayfarer 2')])), { store });
    await handle(cmd(u, 'session', sub('join')), { store });
  }
  return store;
}

describe('commands', () => {
  it('answers Discord pings', async () => {
    expect(await handle({ type: 1 }, { store: memoryStore() })).toEqual({ type: 1 });
  });

  it('creates and shows a sheet', async () => {
    const store = memoryStore();
    const r = await handle(cmd('p1', 'sheet', sub('create', [o('name', 'Aria'), o('dex', 10), o('ins', 8), o('mig', 6), o('wlp', 8), o('level', 5), o('classes', 'Darkblade 2')])), { store });
    expect(text(r)).toContain('Aria');
    const s = store.sheets.get('g1:p1')!;
    expect(s.max.hp).toBe(5 + 30 + 5);
    const shown = await handle(cmd('p2', 'sheet', sub('show', [o('player', 'p1')])), { store });
    expect(text(shown)).toContain('Aria');
  });

  it('imports a builder file from Discord’s CDN only', async () => {
    const store = memoryStore();
    const resolved = { attachments: { a1: { url: 'https://cdn.discordapp.com/attachments/x/kael.json', filename: 'kael.json', size: 900 } } };
    const r = await handle(cmd('p1', 'sheet', sub('import', [o('file', 'a1')]), { data: { name: 'sheet', options: sub('import', [o('file', 'a1')]), resolved } }), {
      store, fetchText: async () => JSON.stringify(builderChar),
    });
    expect(text(r)).toContain('Imported');
    expect(store.sheets.get('g1:p1')!.max.hp).toBe(65);
    const evil = { attachments: { a1: { url: 'https://evil.test/x.json', filename: 'x.json', size: 10 } } };
    const bad = await handle(cmd('p1', 'sheet', sub('import', [o('file', 'a1')]), { data: { name: 'sheet', options: sub('import', [o('file', 'a1')]), resolved: evil } }), { store, fetchText: async () => '{}' });
    expect(text(bad)).toContain('not on Discord');
  });

  it('rolls a check with the right dice, and needs a sheet', async () => {
    const store = memoryStore();
    expect(text(await handle(cmd('p1', 'check', [o('attributes', 'dex+ins')]), { store }))).toContain('no sheet');
    await handle(cmd('p1', 'sheet', sub('create', [o('name', 'Aria'), o('dex', 10), o('ins', 8), o('mig', 6), o('wlp', 8)])), { store });
    const r = await handle(cmd('p1', 'check', [o('attributes', 'dex+ins'), o('difficulty', 10)]), { store, rng: loaded(7, 7) });
    expect(text(r)).toContain('critical success');
    const r2 = await handle(cmd('p1', 'check', [o('attributes', 'dex+ins'), o('difficulty', 13)]), { store, rng: loaded(5, 4) });
    expect(text(r2)).toContain('failure');
  });

  it('tracks HP with Crisis and 0 HP', async () => {
    const store = memoryStore();
    await handle(cmd('p1', 'sheet', sub('quick', [o('name', 'Aria'), o('dex', 8), o('ins', 8), o('mig', 8), o('wlp', 8), o('hp', 40), o('mp', 30)])), { store });
    expect(text(await handle(cmd('p1', 'hp', [o('change', -21)]), { store }))).toContain('In Crisis');
    expect(text(await handle(cmd('p1', 'hp', [o('change', -100)]), { store }))).toContain('0 HP');
    expect(store.sheets.get('g1:p1')!.cur.hp).toBe(0);
    await handle(cmd('p1', 'rest'), { store });
    expect(store.sheets.get('g1:p1')!.cur.hp).toBe(40);
  });

  it("lets only the GM change someone else's HP", async () => {
    const store = await withSheets();
    expect(text(await handle(cmd('p2', 'hp', [o('change', -5), o('player', 'p1')]), { store }))).toContain('Only');
    await handle(cmd('gm', 'hp', [o('change', -5), o('player', 'p1')]), { store });
    const s = store.sheets.get('g1:p1')!;
    expect(s.cur.hp).toBe(s.max.hp - 5);
  });

  it('session roll: keywords pick the pair and everyone rolls from their own sheet', async () => {
    const store = await withSheets();
    const r = await handle(cmd('gm', 'session', sub('roll', [o('prompt', 'The bridge collapses, jump!')])), { store, rng: loaded(3, 3) });
    const t = text(r);
    expect(t).toContain('DEX + MIG');
    expect(t).toContain('ARIA');
    expect(t).toContain('BRAM');
    expect(t).toContain('Hard (13)'); // "collapses" sets the difficulty
    expect(t).toContain('d10');
    expect(text(await handle(cmd('p1', 'session', sub('roll', [o('prompt', 'jump')])), { store }))).toContain('Only the GM');
  });

  it('session roll: the GM can override the pair and target one player', async () => {
    const store = await withSheets();
    const r = await handle(cmd('gm', 'session', sub('roll', [o('prompt', 'jump'), o('attributes', 'wlp+wlp'), o('player', 'p2')])), { store, rng: loaded(4, 4) });
    const t = text(r);
    expect(t).toContain('WLP + WLP');
    expect(t).toContain('BRAM');
    expect(t).not.toContain('ARIA');
  });

  it('fight: initiative order, NPCs and turns that wrap into a new round', async () => {
    const store = await withSheets();
    // Aria rolls 9+8=17, Bram 2+2=4
    const start = await handle(cmd('gm', 'fight', sub('start')), { store, rng: loaded(9, 8, 2, 2) });
    expect(text(start)).toContain('Round 1');
    await handle(cmd('gm', 'fight', sub('add', [o('name', 'Goblin'), o('initiative', 10)])), { store });
    const order = store.sessions.get('ch1')!.fight!.order.map((c) => c.name);
    expect(order).toEqual(['Aria', 'Goblin', 'Bram']);
    await handle(cmd('gm', 'fight', sub('next')), { store });
    await handle(cmd('gm', 'fight', sub('next')), { store });
    const wrap = await handle(cmd('gm', 'fight', sub('next')), { store });
    expect(text(wrap)).toContain('Round 2');
    expect(text(wrap)).toContain('Aria');
  });

  it('refuses outside servers and never pings anyone', async () => {
    const r = await handle({ type: 2, user: { id: 'u', username: 'u' }, data: { name: 'help' } } as Interaction, { store: memoryStore() });
    expect(text(r)).toContain('server');
    const store = await withSheets();
    const ok = await handle(cmd('gm', 'session', sub('status')), { store });
    expect(ok.data!.allowed_mentions).toEqual({ parse: [] });
  });
});

// ─────────────────────────── the Worker and Discord's signatures ───────────────────────────

describe('worker', () => {
  async function signed(body: string, keys: CryptoKeyPair, ts = String(Math.floor(Date.now() / 1000))) {
    const sig = new Uint8Array(await crypto.subtle.sign('Ed25519', keys.privateKey, new TextEncoder().encode(ts + body)));
    return new Request('https://bot.test/', {
      method: 'POST', body,
      headers: { 'X-Signature-Ed25519': Buffer.from(sig).toString('hex'), 'X-Signature-Timestamp': ts, 'content-type': 'application/json' },
    });
  }

  it('answers a signed ping and refuses a bad signature', async () => {
    const keys = (await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair;
    const pub = Buffer.from(new Uint8Array((await crypto.subtle.exportKey('raw', keys.publicKey)) as ArrayBuffer)).toString('hex');
    const env = { DISCORD_PUBLIC_KEY: pub, DB: {} as D1Database };
    const ok = await worker.fetch(await signed('{"type":1}', keys), env);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ type: 1 });

    const tampered = await signed('{"type":1}', keys);
    const bad = await worker.fetch(new Request(tampered, { body: '{"type":2}' }), env);
    expect(bad.status).toBe(401);

    const unsigned = await worker.fetch(new Request('https://bot.test/', { method: 'POST', body: '{"type":1}' }), env);
    expect(unsigned.status).toBe(401);
  });
});

// ─────────────────────────── the GM roll panel ───────────────────────────

function click(user: string, custom_id: string, values?: string[]): Interaction {
  return {
    type: 3, guild_id: 'g1', channel_id: 'ch1',
    member: { user: { id: user, username: user }, permissions: '0' },
    data: { custom_id, component_type: values ? 3 : 2, values },
  };
}
const panelText = (r: any) => JSON.stringify(r.data.components ?? r.data.embeds ?? {});
const walk = (r: any): any[] => { const out: any[] = []; const go = (c: any) => { if (!c) return; out.push(c); (c.components ?? []).forEach(go); go(c.accessory); go(c.component); }; (r.data.components ?? []).forEach(go); return out; };

describe('GM panel', () => {
  it('session start posts Join and GM panel buttons; players join by button', async () => {
    const store = memoryStore();
    const start = await handle(cmd('gm', 'session', sub('start')), { store });
    expect(JSON.stringify(start.data!.components)).toContain('session:join');
    expect(text(await handle(click('p1', 'session:join'), { store }))).toContain('Make a sheet first');
    await handle(cmd('p1', 'sheet', sub('create', [o('name', 'Aria'), o('dex', 10), o('ins', 8), o('mig', 6), o('wlp', 8)])), { store });
    expect(text(await handle(click('p1', 'session:join'), { store }))).toContain('Aria');
    expect(store.sessions.get('ch1')!.players).toEqual(['p1']);
    await handle(click('p1', 'session:leave'), { store });
    expect(store.sessions.get('ch1')!.players).toEqual([]);
  });

  it('opens only for the GM, and only the GM sees it', async () => {
    const store = await withSheets();
    expect(text(await handle(click('p1', 'session:panel'), { store }))).toContain('Only the GM');
    const r = await handle(click('gm', 'session:panel'), { store });
    expect(r.data!.flags).toBe(64 | 32768);
    expect(panelText(r)).toContain('ATHLETICS');
    expect(panelText(r)).toContain('everyone (2)');
    expect(walk(r).length).toBeLessThanOrEqual(40);
    expect(walk(r)[0]).toMatchObject({ type: 17, accent_color: 0xc9a227 });
    expect(panelText(r)).toContain('HP ▰▰▰▰▰');
    expect(text(await handle(cmd('gm', 'session', sub('panel')), { store }))).toContain('only you see this');
  });

  it('menus change the check, players, difficulty and bonus; the panel message updates', async () => {
    const store = await withSheets();
    const a = await handle(click('gm', 'panel:check', ['knowledge']), { store });
    expect(a.type).toBe(7);
    expect(panelText(a)).toContain('KNOWLEDGE');
    const b = await handle(click('gm', 'panel:players', ['p2']), { store });
    expect(panelText(b)).toContain('for Bram');
    await handle(click('gm', 'panel:dl', ['16']), { store });
    const c = await handle(click('gm', 'panel:bonus:+1'), { store });
    expect(panelText(c)).toContain('VERY HARD 16');
    expect(panelText(c)).toContain('BONUS +1');
    expect(store.sessions.get('ch1')!.panel).toMatchObject({ check: 'knowledge', players: ['p2'], dl: 16, bonus: 1 });
  });

  it('Roll posts the result for everyone with the picked check', async () => {
    const store = await withSheets();
    await handle(click('gm', 'panel:check', ['strength']), { store });
    await handle(click('gm', 'panel:dl', ['7']), { store });
    const r = await handle(click('gm', 'panel:roll'), { store, rng: loaded(4, 3) });
    expect(r.type).toBe(4);
    expect(r.data!.flags).toBe(32768);
    const t = text(r);
    expect(t).toContain('Strength · MIG + MIG');
    expect(t).toContain('vs Easy (7)');
    expect(t).toContain('ARIA');
    expect(t).toContain('BRAM');
    expect(t).toContain('2/2 succeed');
  });

  it('Custom opens a popup; its answer becomes the check', async () => {
    const store = await withSheets();
    const modal = await handle(click('gm', 'panel:check', ['custom']), { store });
    expect(modal.type).toBe(9);
    expect(modal.data!.custom_id).toBe('panel:custom');
    const submit: Interaction = {
      type: 5, guild_id: 'g1', channel_id: 'ch1',
      member: { user: { id: 'gm', username: 'gm' }, permissions: '0' },
      data: {
        custom_id: 'panel:custom',
        components: [
          { type: 18, component: { type: 4, custom_id: 'label', value: 'Calm the horses' } },
          { type: 18, component: { type: 3, custom_id: 'a1', values: ['INS'] } },
          { type: 18, component: { type: 3, custom_id: 'a2', values: ['WLP'] } },
        ],
      },
    };
    const updated = await handle(submit, { store });
    expect(updated.type).toBe(7);
    expect(panelText(updated)).toContain('CALM THE HORSES');
    const r = await handle(click('gm', 'panel:roll'), { store, rng: loaded(5, 5) });
    expect(text(r)).toContain('Calm the horses · INS + WLP');
  });

  it("players can't use the panel controls", async () => {
    const store = await withSheets();
    expect(text(await handle(click('p1', 'panel:roll'), { store }))).toContain('Only the GM');
    expect(text(await handle(click('p1', 'panel:dl', ['16']), { store }))).toContain('Only the GM');
  });
});

describe('GM panel buttons', () => {
  const buttons = (r: any) => walk(r).filter((c: any) => c.type === 2 || c.type === 3);
  const style = (r: any, id: string) => buttons(r).find((b: any) => b.custom_id === id)?.style;

  it('check and difficulty buttons light up when picked', async () => {
    const store = await withSheets();
    await handle(click('gm', 'panel:check:precision'), { store });
    const r = await handle(click('gm', 'panel:dl:13'), { store });
    expect(panelText(r)).toContain('PRECISION  DEX+INS  vs HARD 13');
    expect(style(r, 'panel:check:precision')).toBe(1);
    expect(style(r, 'panel:check:athletics')).toBe(2);
    expect(style(r, 'panel:dl:13')).toBe(1);
    expect((await handle(click('gm', 'panel:check:custom'), { store })).type).toBe(9);
  });

  it('player buttons toggle who rolls, never down to nobody, and Everyone resets', async () => {
    const store = await withSheets();
    const off = await handle(click('gm', 'panel:toggle:p1'), { store });
    expect(panelText(off)).toContain('for Bram');
    expect(panelText(off)).toContain('Skips');
    expect(style(off, 'panel:toggle:p1')).toBe(2);
    expect(text(await handle(click('gm', 'panel:toggle:p2'), { store }))).toContain('At least one');
    const back = await handle(click('gm', 'panel:toggle:p1'), { store });
    expect(panelText(back)).toContain('everyone (2)');
    await handle(click('gm', 'panel:toggle:p2'), { store });
    expect(panelText(await handle(click('gm', 'panel:all'), { store }))).toContain('everyone (2)');
  });

  it('shows Crisis on the party rows and the last roll after rolling', async () => {
    const store = await withSheets();
    await handle(cmd('gm', 'hp', [o('change', -30), o('player', 'p2')]), { store });
    await handle(click('gm', 'panel:roll'), { store, rng: loaded(1, 1) });
    const r = await handle(click('gm', 'panel:refresh'), { store });
    expect(panelText(r)).toContain('🩸');
    expect(panelText(r)).toContain('last: Athletics:');
    expect(panelText(r)).toContain('💥');
  });

  it('colors results by outcome', async () => {
    const store = await withSheets();
    await handle(click('gm', 'panel:dl:7'), { store });
    const color = async (...faces: number[]) => ((await handle(click('gm', 'panel:roll'), { store, rng: loaded(...faces) })).data!.components as any[])[0].accent_color;
    expect(await color(6, 6)).toBe(0xffb300); // critical
    expect(await color(4, 4, 5, 3)).toBe(0x43a047); // all pass
    expect(await color(2, 1, 1, 2)).toBe(0xe53935); // all fail
  });

  it('falls back to a menu past four players, staying under 40 parts', async () => {
    const store = await withSheets();
    for (const u of ['p3', 'p4']) {
      await handle(cmd(u, 'sheet', sub('create', [o('name', u), o('dex', 8), o('ins', 8), o('mig', 8), o('wlp', 8), o('classes', 'Darkblade 2, Entropist 1')])), { store });
      await handle(click(u, 'session:join'), { store });
    }
    const four = await handle(click('gm', 'session:panel'), { store });
    expect(walk(four).length).toBeLessThanOrEqual(40);
    expect(buttons(four).filter((b: any) => b.custom_id?.startsWith('panel:toggle:')).length).toBe(4);
    for (const u of ['p5', 'p6']) {
      await handle(cmd(u, 'sheet', sub('create', [o('name', u), o('dex', 8), o('ins', 8), o('mig', 8), o('wlp', 8)])), { store });
      await handle(click(u, 'session:join'), { store });
    }
    const r = await handle(click('gm', 'session:panel'), { store });
    expect(buttons(r).some((b: any) => b.custom_id === 'panel:players')).toBe(true);
    expect(walk(r).length).toBeLessThanOrEqual(40);
  });
});

describe('Discord accepts the panel', () => {
  it('uses only real emojis on buttons and menus (Discord rejects the whole message otherwise)', async () => {
    const store = await withSheets();
    await handle(click('gm', 'panel:check:custom'), { store });
    const r = await handle(click('gm', 'session:panel'), { store });
    const start = await handle(cmd('gm', 'session', sub('start')), { store });
    const emojis = [...walk(r), ...walk(start)].flatMap((c: any) => [c.emoji?.name, ...(c.options ?? []).map((o: any) => o.emoji?.name)]).filter(Boolean);
    expect(emojis.length).toBeGreaterThan(10);
    for (const e of emojis) expect(e, e).toMatch(/^\p{Extended_Pictographic}️?$/u);
  });
});
