// POST /api/membership-subscribe  { planId }   -- integration point, NOT CONNECTED (D-019, spec docs/07 section 6)
// Owner: payments-engineer (Marisol).
//
// Future integration: a Stripe Checkout Session in subscription mode for a plan in public.membership_plans
// (plus 999, host 1500 per property, pro_boost 1900; prices read from the database in cents, never from this
// request). The provider path would then write public.memberships. No client and no admin can write that table,
// and nothing in this build can (no secret key exists, D-016).
//
// Open decision (D-019 "before payments connect"): the Stripe webhook that would write memberships has no user
// token, so it cannot write through RLS, and D-016 forbids the secret key. The leader must choose either a
// webhook-secret-guarded security definer RPC or a narrowly scoped secret key in one Function (which supersedes
// part of D-016), and a new decision must record it. There is no Stripe webhook in this build.
//
// In this build the function does exactly three things: run the guard, enforce the 4 KB body cap, answer
// 501 {"error":"payments_not_enabled"}. It answers 501 whatever app_flags says (the flags only change UI copy).
// It never parses or echoes the request body, never reads a secret, and has no success path.
import type { Config, Context } from '@netlify/functions';
import { requireUser } from './_lib/auth.mts';
import { json, notEnabled, readJson, NO_STORE } from './_lib/http.mts';

const MAX_BODY_BYTES = 4 * 1024;

export default async (req: Request, context: Context): Promise<Response> => {
  const gate = await requireUser(req, context, { roles: ['customer', 'cleaner'], stateChanging: true });
  if (!gate.ok) return gate.response;

  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' }, { ...NO_STORE, Allow: 'POST' });

  // The body is read only to enforce the cap (413). Its content is ignored.
  const body = await readJson(req, MAX_BODY_BYTES);
  if (!body.ok && body.response.status === 413) return body.response;

  return notEnabled('payments_not_enabled');
};

export const config: Config = { path: '/api/membership-subscribe', method: 'POST' };
