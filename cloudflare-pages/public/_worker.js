// One.com hosts the DNS. Pages terminates HTTPS and calls the existing
// Next.js Worker internally with the original URL, cookies and request body.
export default {
  fetch(request, env) {
    const { hostname } = new URL(request.url);
    if (hostname !== 'app.tixit.in' && hostname !== 'tixit-app.pages.dev') {
      return new Response('Not found', { status: 404 });
    }
    return env.FRONTEND.fetch(request);
  },
};
