import type { NextFunction, Request, Response } from 'express';
import { adminAuth } from '../lib/firebase-admin.ts';
import {
  getOrCreateUser,
  getStaffProfileByUid,
  getUserByUid,
  resolveSessionByToken,
  toUserRecordDto,
  UserRecordDto,
} from '../db/users.ts';
import {
  AdminSectionId,
  DepartmentScope,
  hasAdminSectionAccess,
  hasStaffPermission,
  isReadOnlyAuditor,
  isSuperAdminOrOwner,
  PermissionLevel,
  StaffProfileDto,
} from '../server/governance.ts';
import {
  isDemoAccountEmail,
  isDemoModeAllowed,
} from '../server/environment.ts';

export interface AuthenticatedContext {
  user: UserRecordDto;
  staffProfile: StaffProfileDto | null;
  authSource: 'session_token' | 'firebase_id_token';
  sessionId?: string;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthenticatedContext;
    }
  }
}

function parseCookieValue(cookieHeader: string | undefined, cookieName: string): string | null {
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(';');
  for (const part of pairs) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    if (key === cookieName) {
      const raw = part.slice(idx + 1).trim();
      try {
        return decodeURIComponent(raw) || null;
      } catch {
        return raw || null;
      }
    }
  }
  return null;
}

export function extractBearerToken(req: Request): string | null {
  const header = req.header('authorization') || req.header('Authorization') || '';
  if (header.startsWith('Bearer ')) {
    const token = header.slice(7).trim();
    if (token) return token;
  }
  const cookieToken = parseCookieValue(req.headers.cookie, 'urplug_sid');
  return cookieToken && cookieToken.startsWith('ur_') ? cookieToken : null;
}

export async function resolveRequestAuth(req: Request): Promise<AuthenticatedContext | null> {
  const token = extractBearerToken(req);
  if (!token) return null;

  // 1. Check PostgreSQL DB-backed session token first
  if (token.startsWith('ur_')) {
    const resolved = await resolveSessionByToken(token);
    if (!resolved) return null;
    return {
      user: resolved.user,
      staffProfile: resolved.staffProfile,
      authSource: 'session_token',
      sessionId: resolved.sessionId,
    };
  }

  // 2. Otherwise verify Firebase ID token on server (require verified email + revocation check)
  try {
    const decoded = await adminAuth.verifyIdToken(token, true);
    if (!decoded?.uid || !decoded.email || decoded.email_verified !== true) {
      return null;
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof decoded.exp === 'number' && decoded.exp <= nowSec) {
      return null;
    }
    if (typeof decoded.iat === 'number' && decoded.iat > nowSec + 300) {
      return null;
    }
    const existing = await getUserByUid(decoded.uid);
    if (existing?.isSuspended || existing?.restrictionStatus === 'suspended') {
      return null;
    }
    const synced = await getOrCreateUser({
      uid: decoded.uid,
      email: decoded.email,
      name: decoded.name || decoded.email.split('@')[0],
      mfaEnabled: true,
      emailVerified: true,
    });
    if (synced.user.isSuspended || synced.user.restrictionStatus === 'suspended') return null;
    return {
      user: synced.user,
      staffProfile: synced.staffProfile,
      authSource: 'firebase_id_token',
    };
  } catch {
    return null;
  }
}

export function optionalAuth() {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const ctx = await resolveRequestAuth(req);
      if (ctx) {
        req.auth = ctx;
      }
    } catch {
      // Optional auth silently ignores invalid tokens on public routes
    }
    next();
  };
}

export function requireAuth() {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const ctx = await resolveRequestAuth(req);
      if (!ctx) {
        res.status(401).json({
          error: 'Authentication required. Please sign in to continue.',
        });
        return;
      }
      if (ctx.user.isSuspended || ctx.user.restrictionStatus === 'suspended') {
        res.status(403).json({
          error: 'Your account is currently suspended. Contact UrPlug support.',
        });
        return;
      }
      req.auth = ctx;
      next();
    } catch (err) {
      console.error('Authentication check failed:', err);
      res.status(401).json({ error: 'Invalid or expired authentication session.' });
    }
  };
}

export function requireStaffScope(department: DepartmentScope, level: PermissionLevel) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const ctx = req.auth || (await resolveRequestAuth(req));
      if (!ctx) {
        res.status(401).json({ error: 'Staff authentication required.' });
        return;
      }
      if (ctx.user.isSuspended || ctx.user.restrictionStatus === 'suspended') {
        res.status(403).json({ error: 'Account suspended.' });
        return;
      }
      req.auth = ctx;

      const staff = ctx.staffProfile || (await getStaffProfileByUid(ctx.user.uid));
      if (isReadOnlyAuditor(staff) && level !== 'view') {
        res.status(403).json({
          error: 'Forbidden: Read-only Auditor role cannot execute mutations or view unmasked PII.',
        });
        return;
      }
      if (!hasStaffPermission(staff, department, level)) {
        res.status(403).json({
          error: `Forbidden: '${level}' access in '${department}' is required.`,
        });
        return;
      }
      next();
    } catch (err) {
      console.error('Staff authorization check error:', err);
      res.status(403).json({ error: 'Authorization verification failed.' });
    }
  };
}

export function requireAnyStaff() {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const ctx = req.auth || (await resolveRequestAuth(req));
      if (!ctx) {
        res.status(401).json({ error: 'Staff authentication required.' });
        return;
      }
      if (ctx.user.isSuspended || ctx.user.restrictionStatus === 'suspended') {
        res.status(403).json({ error: 'Account suspended.' });
        return;
      }
      req.auth = ctx;
      const staff = ctx.staffProfile || (await getStaffProfileByUid(ctx.user.uid));
      if (!staff || !staff.isActive) {
        res.status(403).json({ error: 'Forbidden: Active staff privileges required.' });
        return;
      }
      next();
    } catch {
      res.status(403).json({ error: 'Staff authorization failed.' });
    }
  };
}

export function requireAdminSection(section: AdminSectionId, mode: 'view' | 'mutate' = 'view') {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const ctx = req.auth || (await resolveRequestAuth(req));
      if (!ctx) {
        res.status(401).json({ error: 'Staff authentication required.' });
        return;
      }
      if (ctx.user.isSuspended || ctx.user.restrictionStatus === 'suspended') {
        res.status(403).json({ error: 'Account suspended.' });
        return;
      }
      req.auth = ctx;
      const staff = ctx.staffProfile || (await getStaffProfileByUid(ctx.user.uid));
      if (!staff || !staff.isActive) {
        res.status(403).json({ error: 'Forbidden: Active staff privileges required.' });
        return;
      }
      if (mode === 'mutate' && isReadOnlyAuditor(staff)) {
        res.status(403).json({
          error: 'Forbidden: Read-only Auditor role cannot modify marketplace or administrative records.',
        });
        return;
      }
      if (!hasAdminSectionAccess(staff, section)) {
        res.status(403).json({
          error: `Forbidden: Admin section '${section}' is outside your role scope.`,
        });
        return;
      }
      next();
    } catch {
      res.status(403).json({ error: 'Admin section authorization failed.' });
    }
  };
}

export function assertNotReadOnlyAuditor(
  staffProfile: StaffProfileDto | null | undefined,
  res: Response
): boolean {
  if (isReadOnlyAuditor(staffProfile)) {
    res.status(403).json({
      error: 'Forbidden: Read-only Auditor accounts are strictly blocked from mutating platform data.',
    });
    return false;
  }
  return true;
}

export function requireSuperAdminOrOwner() {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const ctx = req.auth || (await resolveRequestAuth(req));
      if (!ctx) {
        res.status(401).json({ error: 'Administrator authentication required.' });
        return;
      }
      req.auth = ctx;
      if (ctx.user.isSuspended || ctx.user.restrictionStatus === 'suspended') {
        res.status(403).json({
          error: 'Forbidden: This account has been suspended.',
        });
        return;
      }
      const staff = ctx.staffProfile || (await getStaffProfileByUid(ctx.user.uid));
      if (!isSuperAdminOrOwner(staff)) {
        res.status(403).json({
          error: 'Forbidden: Super Admin or Platform Owner authority is required.',
        });
        return;
      }
      next();
    } catch {
      res.status(403).json({ error: 'Super Admin authorization check failed.' });
    }
  };
}

export function resolveVendorOwnerIdForUser(
  user: UserRecordDto,
  staffProfile: StaffProfileDto | null,
  vendors?: Array<{ id: string; ownerUid?: string | null }>
): string | null {
  if (isSuperAdminOrOwner(staffProfile)) return null;
  const demoAllowed = isDemoModeAllowed() && (Boolean(user.isDemo) || isDemoAccountEmail(user.email));
  if (demoAllowed && (user.uid === 'vendor-prime-uid' || user.email === 'vendor@usedright.demo')) {
    return 'vendor-1';
  }
  if (demoAllowed && (user.uid === 'vendor-pending-uid' || user.email === 'pending@usedright.demo')) {
    return 'vendor-pending';
  }
  if (vendors && vendors.length > 0) {
    const owned = vendors.find((v) => v.ownerUid && v.ownerUid === user.uid);
    if (owned) return owned.id;
    const direct = vendors.find((v) => v.id === user.uid);
    if (direct) return direct.id;
  }
  return user.uid;
}

export { toUserRecordDto };
