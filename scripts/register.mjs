// Registers the slash commands with Discord.
//   DISCORD_APPLICATION_ID=... DISCORD_TOKEN=... npm run register            (global: every server, can take a while to appear)
//   DISCORD_APPLICATION_ID=... DISCORD_TOKEN=... GUILD_ID=... npm run register  (one test server, instant)
// Values can also sit in a .env file next to package.json (never commit it).
import fs from 'node:fs';

if (fs.existsSync('.env')) {
  for (const line of fs.readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const { DISCORD_APPLICATION_ID: app, DISCORD_TOKEN: token, GUILD_ID: guild } = process.env;
const missing = [!app && 'DISCORD_APPLICATION_ID', !token && 'DISCORD_TOKEN'].filter(Boolean);
if (missing.length) {
  console.error(`Missing ${missing.join(' and ')}: put ${missing.length > 1 ? 'them' : 'it'} in .env next to package.json (see README, "Set it up").`);
  process.exit(1);
}

// commands.ts is plain data; Node 22+ can import it directly.
const { COMMANDS } = await import(new URL('../src/commands.ts', import.meta.url).href);
const url = guild
  ? `https://discord.com/api/v10/applications/${app}/guilds/${guild}/commands`
  : `https://discord.com/api/v10/applications/${app}/commands`;
const res = await fetch(url, {
  method: 'PUT',
  headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify(COMMANDS),
});
if (!res.ok) {
  console.error('Discord refused the commands:', res.status, await res.text());
  process.exit(1);
}
console.log(`Registered ${COMMANDS.length} commands ${guild ? `in server ${guild}` : 'globally'}.`);
