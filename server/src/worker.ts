import { httpServerHandler } from 'cloudflare:node';
import { createApp } from './app';
import { withRequestPool } from './db/pool';

if (!process.env.DATABASE_URL) throw new Error('Set the existing DATABASE_URL as a Worker secret');

// The Node entry point starts database-writing background jobs. This entry
// point only serves requests and never imports the scheduler or migrations.
createApp().listen(4000);
const handler = httpServerHandler({ port: 4000 });

export default {
  async fetch(request: Request, _bindings: unknown, context: { waitUntil(task: Promise<unknown>): void }) {
    // Express trusts one proxy. Use Cloudflare's client IP instead of a
    // visitor-supplied forwarding chain when calculating request limits.
    const headers = new Headers(request.headers);
    const clientIp = request.headers.get('cf-connecting-ip');
    if (clientIp) headers.set('x-forwarded-for', clientIp);
    else headers.delete('x-forwarded-for');
    headers.set('x-forwarded-proto', new URL(request.url).protocol.replace(':', ''));
    return withRequestPool(
      () => handler.fetch(new Request(request, { headers })),
      (task) => context.waitUntil(task),
    );
  },
};
