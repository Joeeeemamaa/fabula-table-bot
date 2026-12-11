// Slash command definitions, registered with Discord by scripts/register.mjs.
// Option types: 1 sub-command, 3 string, 4 integer, 6 user, 11 attachment.

const die = (name: string, description: string) => ({
  type: 4, name, description, required: true,
  choices: [6, 8, 10, 12].map((d) => ({ name: `d${d}`, value: d })),
});
const int = (name: string, description: string, required = false, extra: Record<string, unknown> = {}) => ({ type: 4, name, description, required, ...extra });
const str = (name: string, description: string, required = false, extra: Record<string, unknown> = {}) => ({ type: 3, name, description, required, ...extra });
const user = (name: string, description: string) => ({ type: 6, name, description, required: false });
const difficulty = () => int('difficulty', 'Difficulty Level (7 easy, 10 normal, 13 hard, 16 very hard)', false, {
  choices: [
    { name: 'Easy (7)', value: 7 },
    { name: 'Normal (10)', value: 10 },
    { name: 'Hard (13)', value: 13 },
    { name: 'Very hard (16)', value: 16 },
  ],
});
const tracker = (name: string, what: string) => ({
  name,
  description: `Change ${what}: negative to spend or take damage, positive to recover`,
  options: [int('change', 'e.g. -12 or 5', true), user('player', 'Someone else (GM only)')],
});

export const COMMANDS = [
  {
    name: 'sheet',
    description: 'Your character sheet in this server',
    options: [
      {
        type: 1, name: 'create', description: 'Build a character step by step',
        options: [
          str('name', 'Character name', true),
          die('dex', 'Dexterity die'), die('ins', 'Insight die'), die('mig', 'Might die'), die('wlp', 'Willpower die'),
          int('level', 'Level (default 5)', false, { min_value: 1, max_value: 60 }),
          str('classes', 'Classes and levels, e.g. "Darkblade 2, Entropist 1, Wayfarer 2"'),
        ],
      },
      {
        type: 1, name: 'quick', description: 'Paste the key numbers from any sheet',
        options: [
          str('name', 'Character name', true),
          die('dex', 'Dexterity die'), die('ins', 'Insight die'), die('mig', 'Might die'), die('wlp', 'Willpower die'),
          int('hp', 'Max HP', true, { min_value: 1 }), int('mp', 'Max MP', true, { min_value: 0 }),
          int('ip', 'Max IP (default 6)', false, { min_value: 0 }),
          int('def', 'Defense'), int('mdef', 'Magic Defense'), int('init', 'Initiative modifier'),
          int('level', 'Level', false, { min_value: 1, max_value: 60 }),
        ],
      },
      {
        type: 1, name: 'import', description: 'Import from Fabula Ultima Builder (file or share link)',
        options: [
          { type: 11, name: 'file', description: 'The character .json exported from the builder', required: false },
          str('link', 'Or the builder share link'),
        ],
      },
      {
        type: 1, name: 'set', description: 'Adjust numbers the bot could not work out',
        options: [
          int('hp', 'Max HP', false, { min_value: 1 }), int('mp', 'Max MP', false, { min_value: 0 }), int('ip', 'Max IP', false, { min_value: 0 }),
          int('def', 'Defense'), int('mdef', 'Magic Defense'), int('init', 'Initiative modifier'),
        ],
      },
      { type: 1, name: 'show', description: 'Show a character sheet', options: [user('player', 'Whose sheet (default: yours)')] },
      { type: 1, name: 'delete', description: 'Delete your sheet in this server', options: [] },
    ],
  },
  {
    name: 'check',
    description: 'Roll a Check with your character',
    options: [
      str('attributes', 'Two Attributes, e.g. "dex+ins" or "mig mig"', true),
      difficulty(),
      int('bonus', 'Bonus or penalty, e.g. 2 or -1'),
      str('what', 'What you are trying to do (shown with the result)'),
    ],
  },
  tracker('hp', 'Hit Points'),
  tracker('mp', 'Mind Points'),
  tracker('ip', 'Inventory Points'),
  tracker('fp', 'Fabula Points'),
  { name: 'rest', description: 'Rest: recover all HP and MP', options: [user('player', 'Someone else (GM only)')] },
  {
    name: 'session',
    description: 'Session mode: the GM describes, the bot rolls for every player',
    options: [
      { type: 1, name: 'start', description: 'Start a session in this channel (you are the GM)', options: [] },
      { type: 1, name: 'join', description: 'Join the session with your sheet', options: [] },
      { type: 1, name: 'panel', description: 'GM: open your roll panel (menus for the check, players and difficulty)', options: [] },
      { type: 1, name: 'leave', description: 'Leave the session', options: [] },
      {
        type: 1, name: 'roll', description: 'GM: describe what happens; everyone (or one player) rolls',
        options: [
          str('prompt', 'e.g. "The bridge collapses, jump for the ledge!"', true),
          difficulty(),
          str('attributes', 'Override the Attributes the keywords pick, e.g. "dex+mig"'),
          user('player', 'Only this player (default: everyone)'),
          int('bonus', 'Bonus or penalty for everyone'),
        ],
      },
      { type: 1, name: 'status', description: 'Who is in the session, with HP and MP', options: [] },
      { type: 1, name: 'end', description: 'GM: end the session', options: [] },
    ],
  },
  {
    name: 'fight',
    description: 'Initiative and turns',
    options: [
      { type: 1, name: 'start', description: 'GM: roll initiative for every player in the session', options: [] },
      { type: 1, name: 'add', description: 'GM: add an enemy or NPC', options: [str('name', 'Name', true), int('initiative', 'Its initiative score', true)] },
      { type: 1, name: 'next', description: 'GM: next turn', options: [] },
      { type: 1, name: 'end', description: 'GM: end the fight', options: [] },
    ],
  },
  {
    name: 'help',
    description: 'How the bot works',
    options: [],
  },
];
