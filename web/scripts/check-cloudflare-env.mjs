// NEXT_PUBLIC values are compiled into browser code. Runtime Worker variables
// cannot repair a bundle built with localhost or a missing API URL.
for (const name of ['NEXT_PUBLIC_API_URL', 'NEXT_PUBLIC_SITE_URL']) {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} in Cloudflare Build variables before building`);
  const url = new URL(value);
  if (url.protocol !== 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new Error(`${name} must be a public HTTPS URL for deployment`);
  }
  if (url.username || url.password) throw new Error(`${name} must not contain credentials`);
  if (name === 'NEXT_PUBLIC_API_URL' && !url.pathname.replace(/\/$/, '').endsWith('/api/v1')) {
    throw new Error('NEXT_PUBLIC_API_URL must include /api/v1');
  }
}
