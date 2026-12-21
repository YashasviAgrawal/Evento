export const dynamic = 'force-dynamic';

function unavailable() {
  return Response.json(
    { success: false, error: { code: 'API_UNAVAILABLE', message: 'The service is temporarily unavailable. Please try again.' } },
    { status: 502, headers: { 'Cache-Control': 'no-store' } },
  );
}

async function proxy(request: Request) {
  if (process.env.NEXT_PUBLIC_USE_API_PROXY !== '1' || !process.env.NEXT_PUBLIC_API_URL) {
    return new Response(null, { status: 404 });
  }

  const incoming = new URL(request.url);
  const origin = request.headers.get('origin');
  const site = request.headers.get('sec-fetch-site');
  if ((origin && origin !== incoming.origin) || (site && site !== 'same-origin' && site !== 'none')) {
    return new Response(null, { status: 403 });
  }

  // Only the configured API can receive credentials. Keep redirects from
  // sending an authenticated request to another host.
  const target = new URL(process.env.NEXT_PUBLIC_API_URL);
  if (target.origin === incoming.origin || target.protocol !== 'https:') return unavailable();
  target.pathname = target.pathname.replace(/\/$/, '') + incoming.pathname.slice('/api/v1'.length);
  target.search = incoming.search;
  const headers = new Headers();
  for (const name of ['accept', 'authorization', 'content-type', 'user-agent', 'x-cms-authorization']) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const auth = incoming.pathname.startsWith('/api/v1/auth/');
  const refreshCookie = request.headers.get('cookie')?.match(/(?:^|;\s*)(refresh_token=[^;]*)/);
  if (auth && refreshCookie) headers.set('cookie', refreshCookie[1]);

  try {
    const upstream = await fetch(target, {
      method: request.method,
      headers,
      body: request.body,
      ...(request.body ? { duplex: 'half' } : {}),
      cache: 'no-store',
      redirect: 'manual',
    });
    if (upstream.status >= 300 && upstream.status < 400) return unavailable();
    const responseHeaders = new Headers({
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    });
    for (const name of ['content-type', 'content-disposition', 'x-request-id', 'retry-after']) {
      const value = upstream.headers.get(name);
      if (value) responseHeaders.set(name, value);
    }
    const cookie = upstream.headers.get('set-cookie');
    if (auth && cookie?.startsWith('refresh_token=')) responseHeaders.set('set-cookie', cookie);
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
  } catch {
    return unavailable();
  }
}

export { proxy as GET, proxy as POST, proxy as PATCH, proxy as DELETE };
