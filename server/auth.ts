import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { DecodedIdToken, getAuth } from 'firebase-admin/auth';
import type { Request, Response, NextFunction } from 'express';

const DEFAULT_ADMIN_EMAILS = ['billyobemio1989@gmail.com'];

function loadProjectId(): string {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
      if (parsed.projectId) return parsed.projectId;
    }
  } catch {
    // ignore missing config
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

export function getAllowedAdminEmails(): Set<string> {
  const envVal = process.env.ADMIN_EMAILS;
  if (!envVal || !envVal.trim()) {
    return new Set(DEFAULT_ADMIN_EMAILS.map((e) => e.toLowerCase()));
  }
  const emails = envVal
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return new Set(emails.length ? emails : DEFAULT_ADMIN_EMAILS);
}

export function isVerifiedAdminToken(decoded: DecodedIdToken | null | undefined): boolean {
  if (!decoded || !decoded.email || decoded.email_verified !== true) {
    return false;
  }
  return getAllowedAdminEmails().has(decoded.email.toLowerCase());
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

/** Verifies a Firebase ID token (no IAM needed on Starter Tier projects). */
export async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const token = extractBearer(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in with Google.' });
    return;
  }
  try {
    const decoded = await getAdminAuth().verifyIdToken(token);
    req.user = decoded;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired sign-in session. Please sign in again.' });
  }
}

export async function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  await requireAuth(req, res, () => {
    if (!isVerifiedAdminToken(req.user)) {
      res.status(403).json({
        error: 'Admin access required. Only verified administrator accounts can perform this action.',
      });
      return;
    }
    next();
  });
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
