import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { DecodedIdToken, getAuth } from 'firebase-admin/auth';
import type { Request, Response, NextFunction } from 'express';

// Keep in sync with bootstrap admin in firestore.rules and src/lib/firebase.ts
const DEFAULT_ADMIN_EMAILS = ['billyobemio1989@gmail.com'];

function loadProjectId(): string {
  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../firebase-applet-config.json'),
  ];
  for (const cfgPath of candidates) {
    try {
      if (fs.existsSync(cfgPath)) {
        const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
        if (parsed.projectId) return parsed.projectId;
      }
    } catch {
      // try next candidate
    }
  }
  return process.env.GOOGLE_CLOUD_PROJECT || '';
}

function getAdminAuth() {
  const projectId = loadProjectId();
  const app = getApps().length
    ? getApp()
    : initializeApp(projectId ? { projectId } : undefined);
  return getAuth(app);
}

function normalizeEmail(raw: string): string {
  return raw
    .trim()
    .replace(/^["'`]+|["'`]+$/g, '')
    .trim()
    .toLowerCase();
}

export function getAllowedAdminEmails(): Set<string> {
  // Always keep the bootstrap admin email authorized so a misformatted ADMIN_EMAILS secret
  // cannot lock out the project owner (matches firestore.rules).
  const allowed = new Set(DEFAULT_ADMIN_EMAILS.map(normalizeEmail));
  const envVal = process.env.ADMIN_EMAILS;
  if (envVal && envVal.trim()) {
    const entries = envVal.split(/[,;\s]+/);
    for (const raw of entries) {
      const email = normalizeEmail(raw);
      if (email && email.includes('@') && !email.startsWith('my_')) {
        allowed.add(email);
      }
    }
  }
  return allowed;
}

function extractTokenEmail(decoded: DecodedIdToken | null | undefined): string | null {
  if (!decoded) return null;
  if (typeof decoded.email === 'string' && decoded.email.trim()) {
    return normalizeEmail(decoded.email);
  }
  const idEmails = (decoded as { firebase?: { identities?: { email?: unknown } } })
    ?.firebase?.identities?.email;
  if (Array.isArray(idEmails) && typeof idEmails[0] === 'string' && idEmails[0].trim()) {
    return normalizeEmail(idEmails[0]);
  }
  return null;
}

export function getAdminRejectionReason(decoded: DecodedIdToken | null | undefined): string | null {
  if (!decoded) {
    return 'Admin access required. Please sign in with Google.';
  }
  const email = extractTokenEmail(decoded);
  if (!email) {
    return 'Admin access required. Your sign-in token did not include an email address.';
  }
  if (decoded.email_verified !== true) {
    return `Admin access required. Please verify ${email} and sign in again.`;
  }
  if (!getAllowedAdminEmails().has(email)) {
    return `Admin access required. ${email} is not authorized as an administrator.`;
  }
  return null;
}

export function isVerifiedAdminToken(decoded: DecodedIdToken | null | undefined): boolean {
  return getAdminRejectionReason(decoded) === null;
}

export function safeCompareSecret(provided: string | undefined, expected: string | undefined): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export interface AuthedRequest extends Request {
  user?: DecodedIdToken;
}

function extractBearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token || null;
}

async function verifyRequestToken(req: AuthedRequest): Promise<
  { ok: true; decoded: DecodedIdToken } | { ok: false; status: number; error: string }
> {
  const token = extractBearer(req);
  if (!token) {
    return {
      ok: false,
      status: 401,
      error: 'Authentication required. Please sign in with Google.',
    };
  }
  try {
    const decoded = await getAdminAuth().verifyIdToken(token);
    req.user = decoded;
    return { ok: true, decoded };
  } catch (err) {
    console.warn('[auth] verifyIdToken failed:', err instanceof Error ? err.message : String(err));
    return {
      ok: false,
      status: 401,
      error: 'Invalid or expired sign-in session. Please sign in again.',
    };
  }
}

/** Verifies a Firebase ID token (no IAM needed on Starter Tier projects). */
export async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const verified = await verifyRequestToken(req);
  if (!verified.ok) {
    res.status(verified.status).json({ error: verified.error });
    return;
  }
  next();
}

export async function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  const verified = await verifyRequestToken(req);
  if (!verified.ok) {
    res.status(verified.status).json({ error: verified.error });
    return;
  }
  const rejection = getAdminRejectionReason(verified.decoded);
  if (rejection) {
    console.warn('[auth] admin access denied:', {
      hasEmail: Boolean(extractTokenEmail(verified.decoded)),
      emailVerified: verified.decoded.email_verified === true,
      provider: (verified.decoded as { firebase?: { sign_in_provider?: string } })?.firebase?.sign_in_provider,
    });
    res.status(403).json({ error: rejection });
    return;
  }
  next();
}

export function requireSchedulerSecret(req: Request, res: Response, next: NextFunction) {
  const expected = process.env.SCHEDULER_SECRET;
  if (!expected || expected.length < 16) {
    res.status(503).json({
      error: 'SCHEDULER_SECRET is not configured on the server.',
    });
    return;
  }
  const provided =
    extractBearer(req) ??
    (typeof req.headers['x-scheduler-secret'] === 'string'
      ? req.headers['x-scheduler-secret']
      : undefined);

  if (!safeCompareSecret(provided, expected)) {
    res.status(401).json({ error: 'Invalid scheduler credentials.' });
    return;
  }
  next();
}
