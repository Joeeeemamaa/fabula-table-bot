import { verifyKey } from 'discord-interactions';
import { handle, type Interaction } from './handlers';
import { d1Store } from './store';

export interface Env {
  DB: D1Database;
  DISCORD_PUBLIC_KEY: string;
}

// Discord sends every slash command here as a signed POST; anything unsigned is refused.
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'GET') return new Response('Fabula Table Bot is running. Add it to a server from its invite link.', { status: 200 });
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });

    const signature = request.headers.get('X-Signature-Ed25519');
    const timestamp = request.headers.get('X-Signature-Timestamp');
    const body = await request.arrayBuffer();
    if (!signature || !timestamp || !(await verifyKey(body, signature, timestamp, env.DISCORD_PUBLIC_KEY))) {
      return new Response('Bad request signature', { status: 401 });
    }

    const interaction = JSON.parse(new TextDecoder().decode(body)) as Interaction;
    try {
      const out = await handle(interaction, { store: d1Store(env.DB) });
      return Response.json(out);
    } catch (err) {
      console.error('interaction failed', err);
      return Response.json({ type: 4, data: { content: '⚠️ Something went wrong on my side. Try again in a moment.', flags: 64 } });
    }
  },
};
