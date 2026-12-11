// Checks, following the same rules as Fabula Ultima Builder's engine (engine/checks.ts):
// roll the dice of two Attributes and add any bonus. The Check succeeds when the Result meets the
// Difficulty Level. Two equal dice showing 6 or more are a critical success (always succeeds);
// two 1s are a fumble (always fails).

export type Attr = 'DEX' | 'INS' | 'MIG' | 'WLP';
export type Die = 6 | 8 | 10 | 12;
export const ATTRS: Attr[] = ['DEX', 'INS', 'MIG', 'WLP'];
export const ATTR_NAMES: Record<Attr, string> = { DEX: 'Dexterity', INS: 'Insight', MIG: 'Might', WLP: 'Willpower' };
export const DICE: Die[] = [6, 8, 10, 12];

export interface Roll {
  dice: [Die, Die];
  values: [number, number];
  bonus: number;
  total: number;
  /** High Roll: the higher of the two dice (used for damage). */
  hr: number;
  crit: boolean;
  fumble: boolean;
}

export const DIFFICULTIES: { dl: number; name: string }[] = [
  { dl: 7, name: 'Easy' },
  { dl: 10, name: 'Normal' },
  { dl: 13, name: 'Hard' },
  { dl: 16, name: 'Very hard' },
];

export const difficultyName = (dl: number) => DIFFICULTIES.find((d) => d.dl === dl)?.name ?? `DL ${dl}`;

/** A fair random integer in [0, n) from the platform's crypto source. */
export type Rng = (n: number) => number;
export const cryptoRng: Rng = (n) => {
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x1_0000_0000 / n) * n; // reject the tail so every face is equally likely
  do crypto.getRandomValues(buf); while (buf[0] >= limit);
  return buf[0] % n;
};

export function makeRoll(dice: [Die, Die], values: [number, number], bonus: number): Roll {
  const [a, b] = values;
  return { dice, values, bonus, total: a + b + bonus, hr: Math.max(a, b), crit: a === b && a >= 6, fumble: a === 1 && b === 1 };
}

export function rollCheck(dice: [Die, Die], bonus = 0, rng: Rng = cryptoRng): Roll {
  return makeRoll(dice, [1 + rng(dice[0]), 1 + rng(dice[1])], bonus);
}

export function succeeds(roll: Roll, dl: number): boolean {
  if (roll.fumble) return false;
  return roll.crit || roll.total >= dl;
}

/** Fumbles lose to anything, critical successes beat anything, otherwise the higher Result wins. */
export function opposedWinner(a: Roll, b: Roll): 'a' | 'b' | 'tie' {
  const rank = (r: Roll) => (r.fumble ? 0 : r.crit ? 2 : 1);
  if (rank(a) !== rank(b)) return rank(a) > rank(b) ? 'a' : 'b';
  return a.total === b.total ? 'tie' : a.total > b.total ? 'a' : 'b';
}

export function describeRoll(r: Roll): string {
  const mods = r.bonus ? ` ${r.bonus > 0 ? '+' : '−'} ${Math.abs(r.bonus)}` : '';
  const sum = `[d${r.dice[0]}: ${r.values[0]}] + [d${r.dice[1]}: ${r.values[1]}]${mods} = **${r.total}**`;
  return r.crit ? `${sum} · critical success!` : r.fumble ? `${sum} · fumble!` : sum;
}

/** "dex+ins", "DEX INS", "dex/ins" → ['DEX','INS']; null when it isn't two Attributes. */
export function parsePair(text: string): [Attr, Attr] | null {
  const parts = text.toUpperCase().split(/[^A-Z]+/).filter(Boolean);
  if (parts.length !== 2) return null;
  const alias: Record<string, Attr> = { DEX: 'DEX', DEXTERITY: 'DEX', INS: 'INS', INSIGHT: 'INS', MIG: 'MIG', MIGHT: 'MIG', WLP: 'WLP', WIL: 'WLP', WILLPOWER: 'WLP' };
  const a = alias[parts[0]], b = alias[parts[1]];
  return a && b ? [a, b] : null;
}
