import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POST, GET } from '../src/app/api/v1/[...path]/route.ts';

process.env.NEXT_PUBLIC_USE_API_PROXY = '1';
process.env.NEXT_PUBLIC_API_URL = 'https://api.example.org/api/v1';
const site = 'https://web.example.org';
const login = site + '/api/v1/auth/login';

test('login forwards the JSON body and returns a private session cookie', async (t) => {
  const body = JSON.stringify({ email: 'example@example.org', password: 'dummy' });
  const cookie = 'refresh_token=test; Path=/api/v1/auth; HttpOnly; Secure; SameSite=Strict';
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ success: true }, { headers: { 'set-cookie': cookie, 'cache-control': 'public' } }));
  const response = await POST(new Request(login, {
    method: 'POST', headers: { origin: site, 'content-type': 'application/json', cookie: 'other=private' }, body,
  }));
  const [url, options] = fetch.mock.calls[0].arguments;
  assert.equal(url.href, 'https://api.example.org/api/v1/auth/login');
  assert.equal(options.redirect, 'manual');
  assert.equal(options.headers.has('cookie'), false);
  assert.equal(options.headers.has('origin'), false);
  assert.equal(await new Response(options.body).text(), body);
  assert.equal(response.headers.get('set-cookie'), cookie);
  assert.match(response.headers.get('cache-control'), /no-store/);
});

test('session checks carry only the API cookie and preserve authentication errors', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ error: { code: 'TOKEN_EXPIRED' } }, { status: 401 }));
  const response = await GET(new Request(site + '/api/v1/auth/me', {
    headers: { authorization: 'Bearer example', cookie: 'other=private; refresh_token=test' },
  }));
  const { headers } = fetch.mock.calls[0].arguments[1];
  assert.equal(headers.get('cookie'), 'refresh_token=test');
  assert.equal(headers.get('authorization'), 'Bearer example');
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error.code, 'TOKEN_EXPIRED');
});

test('cross-origin submissions never reach the backend', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () => new Response());
  const response = await POST(new Request(login, { method: 'POST', headers: { origin: 'https://other.example.org' } }));
  assert.equal(response.status, 403);
  assert.equal(fetch.mock.callCount(), 0);
});

test('an upstream redirect cannot send credentials to another site', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.redirect('https://other.example.org', 307));
  const response = await POST(new Request(login, { method: 'POST', body: '{}' }));
  assert.equal(response.status, 502);
  assert.equal(response.headers.get('location'), null);
  assert.equal(fetch.mock.callCount(), 1);
});
