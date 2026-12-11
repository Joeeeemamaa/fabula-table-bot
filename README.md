# Fabula Table Bot

A Discord bot for **Fabula Ultima** tables. Each player keeps a character sheet in the bot. In **session mode** the GM describes what happens and the bot works out the right Check from the words, then rolls it for every player from their own sheet.

> Unofficial fan tool. Fabula Ultima is by Need Games. This bot uses the game's mechanics (dice, Checks, HP/MP/IP) and class names, never its rule text.

## What it does

| Command | |
|---|---|
| `/sheet create` | Build a character: name, the four Attribute dice, level, classes (`Darkblade 2, Entropist 1`). HP, MP, IP, Defense and Magic Defense are worked out for you. |
| `/sheet quick` | Paste the key numbers from any sheet. |
| `/sheet import` | Upload the `.json` exported from [Fabula Ultima Builder](https://github.com/Joeeeemamaa/fabula-ultima-builder), or paste its share link. |
| `/sheet show` · `/sheet set` · `/sheet delete` | Look, adjust what the bot couldn't count (armor, special effects), remove. |
| `/check dex+ins difficulty:10` | A Check from your sheet. Equal dice of 6+ are a critical success, double 1s a fumble. |
| `/hp -12` · `/mp -10` · `/ip -1` · `/fp -1` · `/rest` | Trackers. Half HP or less puts you **in Crisis**; the GM can change anyone's. |
| `/session start` · `join` · `roll` · `status` · `end` | Session mode (below). |
| `/fight start` · `add` · `next` · `end` | Initiative (DEX + INS) for every player, enemies the GM adds, turns and rounds. |

### Session mode

```
GM:   /session roll prompt:"The bridge collapses, jump for the ledge!"

Bot:  DEX + MIG vs Hard (13)
      Aria: [d10: 9] + [d6: 4] = 13 → ✅ success
      Bram: [d6: 2] + [d10: 7] = 9  → ❌ failure
      Dexterity + Might: "jump" → athletics. Difficulty (from "collapses"). 1/2 succeed.
```

The words pick the Attributes with a fixed keyword table, in English and French (`src/keywords.ts`): *jump, climb, swim* → DEX + MIG, *notice, search, persuade* → INS + WLP, *lift, break* → MIG + MIG, *recall, decipher* → INS + INS, *resist, endure* → MIG + WLP, *fear, focus* → WLP + WLP, and so on. Words like *dangerous* or *easy* set the Difficulty. The footer always says which word decided. The GM can override the Attributes, the Difficulty, or roll for one player only.

## How it's built

- **Cloudflare Workers** (free plan): Discord sends each slash command as a signed HTTP request, so there is no always-on process to host.
- **D1** (Cloudflare's SQLite) keeps one sheet per player per server, and one session per channel.
- Every request's **Ed25519 signature** is checked; unsigned or tampered requests get a 401.
- Dice use `crypto.getRandomValues` with rejection sampling, so every face is equally likely.
- The Check rules are the same as Fabula Ultima Builder's engine. Class bonuses are generated from the builder's data by `scripts/gen-classes.mts`, keeping only names and HP/MP/IP numbers.
- Tests (`npm test`) cover the rules, the keyword reading, builder imports (file and share link), every command flow and the signature check.

## Set it up

You need a free [Cloudflare](https://dash.cloudflare.com/sign-up) account and a Discord application.

1. **Discord app.** In the [Developer Portal](https://discord.com/developers/applications), create an application. Note its **Application ID** and **Public Key** (General Information), and on the **Bot** page reset and copy the **token**. Keep the token secret.
2. **Install and log in.**
   ```bash
   npm install
   npx wrangler login
   ```
3. **Database.** Create it, put the `database_id` it prints into `wrangler.jsonc`, then create the tables:
   ```bash
   npx wrangler d1 create fabula-table-bot
   npm run db:remote
   ```
4. **Deploy.** Store the public key as a secret, then deploy:
   ```bash
   npx wrangler secret put DISCORD_PUBLIC_KEY
   npm run deploy
   ```
   Wrangler prints the Worker's URL, like `https://fabula-table-bot.<you>.workers.dev`.
5. **Point Discord at it.** In the Developer Portal, paste that URL into **Interactions Endpoint URL** and save. Discord pings it, and the bot has to answer correctly for the save to go through.
6. **Register the commands.** Put the ID and token in a `.env` file (it's git-ignored):
   ```
   DISCORD_APPLICATION_ID=...
   DISCORD_TOKEN=...
   GUILD_ID=...        # optional: your test server, where commands appear instantly
   ```
   ```bash
   npm run register
   ```
7. **Invite it.** In **OAuth2 → URL Generator**, tick `applications.commands` (and `bot`), open the link and pick your server.

## Develop

```bash
cp .dev.vars.example .dev.vars   # a public key for local runs
npm run db:local
npm run dev                      # http://127.0.0.1:8787
npm test
npm run typecheck
```
