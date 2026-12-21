import rateLimit, { type Options } from 'express-rate-limit';
import type { Request, RequestHandler } from 'express';
import { env } from '../config/env';
import { TooManyRequestsError } from '../utils/errors';

/**
 * Rate limits are stored in memory, which is correct for a single instance.
 * Behind more than one API process, swap the store for the Redis store —
 * that is the only change required.
 */
function build(options: Partial<Options> & { windowMs: number; limit: number }): RequestHandler {
  // Workers permit timers only inside a request. The memory store starts a
  // cleanup timer, so construct it lazily on the first request in the isolate.
  let limiter: ReturnType<typeof rateLimit> | undefined;
  return (req, res, next) => {
    limiter ??= rateLimit({
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      // Disabling limits under test keeps the suite from flaking on the 20th call.
      skip: () => env.isTest,
      handler: (_req, _res, next) => next(new TooManyRequestsError(options.message as string | undefined)),
      ...options,
    });
    return limiter(req, res, next);
  };
}

/** Broad protection for the whole API surface. */
export const globalLimiter = build({
  windowMs: 60_000,
  limit: 300,
});

/**
 * Credential endpoints. Keyed by email when one is supplied so an attacker
 * cannot lock out a victim by consuming their allowance from another IP,
 * and so rotating IPs does not reset the per-account budget.
 */
export const authLimiter = build({
  windowMs: 15 * 60_000,
  limit: 20,
  message: 'Too many authentication attempts. Try again in a few minutes.',
  keyGenerator: (req: Request) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.toLowerCase() : '';
    return email ? `auth:${email}` : `auth-ip:${req.ip}`;
  },
});

/**
 * CMS sign-in. Tighter than `authLimiter` and on its own budget: the CMS has no
 * self-service signup, so there is no legitimate reason for many attempts, and
 * sharing a bucket with the storefront would let ordinary shopper traffic eat
 * the allowance (or vice versa) for the same address.
 */
export const cmsAuthLimiter = build({
  windowMs: 15 * 60_000,
  limit: 10,
  message: 'Too many sign-in attempts. Try again in a few minutes.',
  keyGenerator: (req: Request) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.toLowerCase() : '';
    return email ? `cms-auth:${email}` : `cms-auth-ip:${req.ip}`;
  },
});

/** OTP requests are the most abusable endpoint — they cost us money to send. */
export const otpLimiter = build({
  windowMs: 10 * 60_000,
  limit: 5,
  message: 'Too many OTP requests. Please wait before requesting another code.',
  keyGenerator: (req: Request) => {
    const identifier = typeof req.body?.email === 'string' ? req.body.email.toLowerCase() : req.ip;
    return `otp:${identifier}`;
  },
});

/** Booking creation: generous for humans, tight enough to stop inventory griefing. */
export const bookingLimiter = build({
  windowMs: 60_000,
  limit: 15,
  message: 'Too many booking attempts. Please wait a moment.',
  keyGenerator: (req: Request) => `booking:${req.user?.id ?? req.ip}`,
});

export const uploadLimiter = build({
  windowMs: 60_000,
  limit: 30,
});
