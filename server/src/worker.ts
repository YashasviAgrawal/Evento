// First deployment can precede dashboard secret entry. Never load the Node
// app (or its development defaults) until production credentials are present.
const required = ['DATABASE_URL', 'JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'CMS_JWT_ACCESS_SECRET', 'QR_SECRET'];
// Express initializes its middleware wrappers during module evaluation.
// Workers restrict this initialization once a request is in progress.
const app: typeof import('./worker-app').default | null =
  required.every((key) => process.env[key]?.trim()) ? require('./worker-app').default : null;

export default {
  async fetch(request: Request, bindings: unknown, context: { waitUntil(task: Promise<unknown>): void }) {
    if (!app) {
      return Response.json(
        { success: false, error: { code: 'SERVICE_UNAVAILABLE', message: 'Service temporarily unavailable' } },
        { status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '60' } },
      );
    }

    return app.fetch(request, bindings, context);
  },
};
