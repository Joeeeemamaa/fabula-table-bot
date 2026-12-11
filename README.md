# Fabula Table Bot

A Discord bot for **Fabula Ultima** tables. Each player keeps a character sheet in the bot. In **session mode** the GM gets a private **roll panel**: pick the check, who rolls and the Difficulty from menus, press **Roll**, and the bot rolls for each player from their own sheet. Made for voice games, where the GM talks instead of typing.

> Unofficial fan tool. Fabula Ultima is by Need Games. This bot uses the game's mechanics (dice, Checks, HP/MP/IP) and class names, never its rule text.

## What it does

| Command | |
|---|---|
| `/sheet create` | Build a character: name, the four Attribute dice, level, classes (`Darkblade 2, Entropist 1`). HP, MP, IP, Defense and Magic Defense are worked out for you. |
| `/sheet quick` | Paste the key numbers from any sheet. |
| `/sheet import` | Upload the `.json` exported from Fabula Ultima Builder, or paste its share link. |
| `/sheet show` · `/sheet set` · `/sheet delete` | Look, adjust what the bot couldn't count (armor, special effects), remove. |
| `/check dex+ins difficulty:10` | A Check from your sheet. Equal dice of 6+ are a critical success, double 1s a fumble. |
| `/hp -12` · `/mp -10` · `/ip -1` · `/fp -1` · `/rest` | Trackers. Half HP or less puts you **in Crisis**; the GM can change anyone's. |
| `/session start` · `panel` · `join` · `roll` · `status` · `end` | Session mode with the GM's roll panel (below). |
| `/fight start` · `add` · `next` · `end` | Initiative (DEX + INS) for every player, enemies the GM adds, turns and rounds. |

### Session mode and the GM panel

`/session start` posts a message with three buttons: players press **Join**, and the GM presses **GM panel**. The panel is a message only the GM sees, built so a GM on voice chat can run rolls in two clicks:

It's styled like a JRPG battle menu: a gold-edged box, a ▸ cursor on whoever rolls, and monospace stat lines.

```
┃ ⚔️ Party · Round 2
┃ GM panel · only you see this
┃ ────────
┃ ▸ ARIA     Lv5  HP ▰▰▰▰▱ 32/40   MP ▰▰▰▱▱ 27/45       [🎲 Rolls]
┃   Wayfarer 2, Sharpshooter 3
┃   BRAM     Lv5  HP ▰▰▱▱▱ 20/55   MP ▰▰▰▰▰ 45/45 🩸    [💤 Skips]
┃   Darkblade 3
┃ ────────
┃ 👁️ ▸ AWARENESS  INS+WLP  vs HARD 13  BONUS +1
┃ for Aria · last: Athletics: Aria 13 ✅ · Bram 8 ❌
┃ [Athletics] [Precision] [Awareness] [Knowledge] [Strength]
┃ [Endurance] [Resolve] [Composure] [Custom…]
┃ [Easy 7] [Normal 10] [Hard 13] [Very hard 16] [🎲 Roll]
┃ [Bonus −1] [Bonus +1] [Everyone] [Refresh]
```

- **Party rows:** each player's level, classes, HP and MP, Crisis (🩸) or 0 HP (💀), and a **Rolls / Skips** button beside them (past four players, a menu instead).
- **Checks:** eight common checks as buttons; the picked one lights up. Athletics DEX + MIG, Precision DEX + INS, Awareness INS + WLP, Knowledge INS + INS, Strength MIG + MIG, Endurance MIG + WLP, Resolve WLP + WLP, Composure DEX + WLP.
- **Custom…** opens a popup: name what they're doing ("Calm the horses") and pick any two Attributes.
- **Difficulty** buttons, **Bonus −1 / +1**, and **Everyone** to put the whole party back in.
- **Roll** posts the results for the whole channel in the same style. The box's edge is gold on a critical success, green when everyone passes, red when everyone fails:

```
┃ 👁️ Awareness · INS + WLP
┃ vs Hard (13) · bonus +1
┃ ────────
┃ ▸ ARIA     d8 8 + d8 5  +1 = 14  ✅ success
┃ ▸ BRAM     d8 6 + d8 6  +1 = 13  ✨ critical success
┃ ────────
┃ 2/2 succeed
```

The panel and results use Discord's newer message layout (Components V2: containers, sections, dividers).

Prefer typing? `/session roll prompt:"The bridge collapses, jump!"` reads the words instead: a fixed keyword table in English and French (`src/keywords.ts`) picks the Attributes ("jump" → DEX + MIG) and the Difficulty ("collapses" → Hard), and the result says which word decided.

## How it's built

- **Cloudflare Workers** (free plan): Discord sends each slash command as a signed HTTP request, so there is no always-on process to host.
- **D1** (Cloudflare's SQLite) keeps one sheet per player per server, and one session per channel.
- Every request's **Ed25519 signature** is checked; unsigned or tampered requests get a 401.
- Dice use `crypto.getRandomValues` with rejection sampling, so every face is equally likely.
- The Check rules are the same as Fabula Ultima Builder's engine. Class bonuses are generated from the builder's data by `scripts/gen-classes.mts`, keeping only names and HP/MP/IP numbers.
- Tests (`npm test`) cover the rules, the keyword reading, builder imports (file and share link), every command flow, the GM panel's buttons, menus and popup, and the signature check.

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
