import crypto from 'node:crypto';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { db } from './index.ts';
import { authSessions, staffProfiles, users } from './schema.ts';
import {
  AdminRolePresetId,
  ALL_DEPARTMENTS,
  createFullPermissionsMap,
  DepartmentScope,
  inferRolePresetFromProfile,
  PLATFORM_OWNER_EMAIL,
  StaffHierarchyRole,
  StaffPermissionsMap,
  StaffProfileDto,
} from '../server/governance.ts';

export interface UserRecordDto {
  uid: string;
  email: string;
  name: string;
  phone: string;
  state: string;
  preferredDeliveryState?: string | null;
  preferredDeliveryCity?: string | null;
  locationSuggestionsEnabled?: boolean;
  preferredLocationConfirmedAt?: string | null;
  role: string;
  isSuspended: boolean;
  sessionVersion: number;
  mfaEnabled: boolean;
  isDemo?: boolean;
  emailVerified?: boolean;
  phoneVerified?: boolean;
  primaryContactChannel?: 'email' | 'phone';
  restrictionStatus?: 'active' | 'restricted' | 'suspended';
  restrictionReason?: string | null;
  birthDay?: number | null;
  birthMonth?: number | null;
  birthdayOptIn?: boolean;
  marketingOptIn?: boolean;
  lastBirthdayNotifiedYear?: number | null;
  ninStatus?:
    | 'not_started'
    | 'awaiting_user'
    | 'in_progress'
    | 'unverified'
    | 'pending'
    | 'verified'
    | 'passed'
    | 'failed'
    | 'mismatch'
    | 'manual_review'
    | 'expired'
    | 'cancelled'
    | 'provider_unavailable'
    | 'not_configured';
  ninLast4?: string | null;
  ninVerifiedName?: string | null;
  verifiedLegalName?: string | null;
  ninMismatchReported?: boolean;
  ninMismatchNotes?: string | null;
  ninConsentRecordedAt?: string | null;
  livenessStatus?:
    | 'not_started'
    | 'awaiting_user'
    | 'in_progress'
    | 'pending'
    | 'passed'
    | 'failed'
    | 'manual_review'
    | 'needs_manual_review'
    | 'expired'
    | 'cancelled'
    | 'provider_unavailable'
    | 'not_configured';
  livenessAvatarConsent?: boolean;
  faceMatchStatus?: 'not_performed' | 'pending' | 'matched' | 'not_matched' | 'mismatch' | 'unavailable';
  profileAvatarFileId?: string | null;
  lastLoginAt?: string | null;
}

export function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPasswordScrypt(password: string, storedHash?: string | null): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const storedBuf = Buffer.from(keyHex, 'hex');
    if (derived.length !== storedBuf.length) return false;
    return crypto.timingSafeEqual(derived, storedBuf);
  } catch {
    return false;
  }
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export async function getOrCreateUser(data: {
  uid: string;
  email: string;
  name?: string | null;
  phone?: string | null;
  state?: string | null;
  role?: string;
  passwordHash?: string | null;
  mfaEnabled?: boolean;
  emailVerified?: boolean;
  phoneVerified?: boolean;
  primaryContactChannel?: 'email' | 'phone';
  birthDay?: number | null;
  birthMonth?: number | null;
  birthdayOptIn?: boolean;
  marketingOptIn?: boolean;
}): Promise<{ user: UserRecordDto; staffProfile: StaffProfileDto | null }> {
  try {
    const normalizedEmail = data.email.trim().toLowerCase();
    const isOwnerEmail = normalizedEmail === PLATFORM_OWNER_EMAIL;
    const requestedRole = isOwnerEmail ? 'admin' : data.role || 'buyer';

    const existing = await db
      .select()
      .from(users)
      .where(eq(users.uid, data.uid))
      .limit(1);

    const existingByEmail =
      existing.length === 0
        ? await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1)
        : [];

    const targetUid = existing[0]?.uid ?? existingByEmail[0]?.uid ?? data.uid;
    const existingRole = existing[0]?.role ?? existingByEmail[0]?.role;

    const finalRole = isOwnerEmail
      ? 'admin'
      : existingRole === 'admin'
      ? 'admin'
      : existingRole || requestedRole;

    const [upserted] = await db
      .insert(users)
      .values({
        uid: targetUid,
        email: normalizedEmail,
        name: data.name?.trim() || normalizedEmail.split('@')[0] || 'UrPlug User',
        phone: data.phone || '',
        state: data.state || 'Lagos State',
        role: finalRole,
        passwordHash: data.passwordHash ?? null,
        isSuspended: false,
        sessionVersion: 1,
        mfaEnabled: Boolean(data.mfaEnabled),
        emailVerified: Boolean(data.emailVerified),
        phoneVerified: Boolean(data.phoneVerified),
        primaryContactChannel: data.primaryContactChannel || 'email',
        birthDay: data.birthDay ?? null,
        birthMonth: data.birthMonth ?? null,
        birthdayOptIn: Boolean(data.birthdayOptIn),
        marketingOptIn: Boolean(data.marketingOptIn),
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: normalizedEmail,
          name: data.name?.trim() || existing[0]?.name || existingByEmail[0]?.name || 'UrPlug User',
          role: finalRole,
          ...(data.emailVerified !== undefined ? { emailVerified: Boolean(data.emailVerified) } : {}),
          updatedAt: new Date(),
        },
      })
      .returning();

    if (isOwnerEmail) {
      await ensurePlatformOwnerStaffProfile(upserted.uid, upserted.email, upserted.name);
    }

    const staff = await getStaffProfileByUid(upserted.uid);
    return {
      user: toUserRecordDto(upserted),
      staffProfile: staff,
    };
  } catch (error) {
    console.error('Error syncing user account:', error);
    throw new Error('Failed to sync user account', { cause: error });
  }
}

export async function ensurePlatformOwnerStaffProfile(
  uid: string,
  email: string,
  fullName: string
): Promise<void> {
  try {
    const fullPerms = createFullPermissionsMap();
    await db
      .insert(staffProfiles)
      .values({
        userUid: uid,
        email: email.toLowerCase(),
        fullName: fullName || 'Platform Owner',
        hierarchyRole: 'platform_owner',
        rolePreset: 'super_admin',
        departments: [...ALL_DEPARTMENTS],
        permissions: fullPerms,
        isActive: true,
        mfaRequired: false,
        createdBy: 'system',
      })
      .onConflictDoUpdate({
        target: staffProfiles.userUid,
        set: {
          hierarchyRole: 'platform_owner',
          rolePreset: 'super_admin',
          departments: [...ALL_DEPARTMENTS],
          permissions: fullPerms,
          isActive: true,
          updatedAt: new Date(),
        },
      });
  } catch (error) {
    console.error('Error ensuring platform owner profile:', error);
    throw new Error('Failed to initialize platform owner profile', { cause: error });
  }
}

export async function getUserByEmail(email: string) {
  try {
    const normalized = email.trim().toLowerCase();
    const rows = await db.select().from(users).where(eq(users.email, normalized)).limit(1);
    return rows[0] || null;
  } catch (error) {
    console.error('Error fetching user by email:', error);
    throw new Error('Failed to load user record', { cause: error });
  }
}

export async function getUserByUid(uid: string) {
  try {
    const rows = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    return rows[0] || null;
  } catch (error) {
    console.error('Error fetching user by uid:', error);
    throw new Error('Failed to load user record', { cause: error });
  }
}

function mapStaffProfileRow(row: typeof staffProfiles.$inferSelect): StaffProfileDto {
  const base: StaffProfileDto = {
    userUid: row.userUid,
    email: row.email,
    fullName: row.fullName,
    hierarchyRole: row.hierarchyRole as StaffHierarchyRole,
    rolePreset: (row.rolePreset as AdminRolePresetId) || undefined,
    departments: (row.departments || []) as DepartmentScope[],
    permissions: (row.permissions || {}) as StaffPermissionsMap,
    isActive: row.isActive,
    mfaRequired: row.mfaRequired,
    createdBy: row.createdBy,
    updatedAt: row.updatedAt.toISOString(),
  };
  return {
    ...base,
    rolePreset: inferRolePresetFromProfile(base),
  };
}

export async function getStaffProfileByUid(uid: string): Promise<StaffProfileDto | null> {
  try {
    const rows = await db
      .select()
      .from(staffProfiles)
      .where(eq(staffProfiles.userUid, uid))
      .limit(1);
    if (!rows[0]) return null;
    return mapStaffProfileRow(rows[0]);
  } catch (error) {
    console.error('Error fetching staff profile:', error);
    throw new Error('Failed to load staff profile', { cause: error });
  }
}

export async function listAllStaffProfiles(): Promise<StaffProfileDto[]> {
  try {
    const rows = await db.select().from(staffProfiles);
    return rows.map(mapStaffProfileRow);
  } catch (error) {
    console.error('Error listing staff profiles:', error);
    throw new Error('Failed to list staff profiles', { cause: error });
  }
}

export async function createDbSession(params: {
  uid: string;
  role: string;
  sessionVersion: number;
  ttlHours?: number;
}): Promise<{ token: string; sessionId: string; expiresAt: string }> {
  try {
    const rawToken = `ur_${crypto.randomBytes(32).toString('hex')}`;
    const tokenHash = hashSessionToken(rawToken);
    const sessionId = `sess-${crypto.randomUUID()}`;
    const ttlMs = (params.ttlHours ?? 24) * 3600 * 1000;
    const expiresAt = new Date(Date.now() + ttlMs);

    await db.insert(authSessions).values({
      id: sessionId,
      userUid: params.uid,
      tokenHash,
      roleSnapshot: params.role,
      sessionVersion: params.sessionVersion,
      expiresAt,
    });

    return {
      token: rawToken,
      sessionId,
      expiresAt: expiresAt.toISOString(),
    };
  } catch (error) {
    console.error('Error creating auth session:', error);
    throw new Error('Failed to create session', { cause: error });
  }
}

export async function resolveSessionByToken(rawToken: string): Promise<{
  user: UserRecordDto;
  staffProfile: StaffProfileDto | null;
  sessionId: string;
} | null> {
  try {
    const tokenHash = hashSessionToken(rawToken);
    const now = new Date();
    const rows = await db
      .select({
        session: authSessions,
        user: users,
      })
      .from(authSessions)
      .innerJoin(users, eq(authSessions.userUid, users.uid))
      .where(
        and(
          eq(authSessions.tokenHash, tokenHash),
          isNull(authSessions.revokedAt),
          gt(authSessions.expiresAt, now)
        )
      )
      .limit(1);

    if (!rows[0]) return null;
    const { session, user } = rows[0];
    if (
      user.isSuspended ||
      user.restrictionStatus === 'suspended' ||
      session.sessionVersion !== user.sessionVersion
    ) {
      return null;
    }

    const staffProfile = await getStaffProfileByUid(user.uid);
    return {
      user: toUserRecordDto(user),
      staffProfile,
      sessionId: session.id,
    };
  } catch (error) {
    console.error('Error resolving auth session:', error);
    throw new Error('Failed to validate session', { cause: error });
  }
}

export async function revokeSingleSessionByToken(rawToken: string): Promise<void> {
  try {
    const tokenHash = hashSessionToken(rawToken);
    await db
      .update(authSessions)
      .set({ revokedAt: new Date() })
      .where(eq(authSessions.tokenHash, tokenHash));
  } catch (error) {
    console.error('Error revoking session:', error);
    throw new Error('Failed to revoke session', { cause: error });
  }
}

export async function revokeAllUserSessions(uid: string): Promise<void> {
  try {
    const existing = await getUserByUid(uid);
    const nextVersion = (existing?.sessionVersion ?? 1) + 1;
    await db
      .update(users)
      .set({ sessionVersion: nextVersion, updatedAt: new Date() })
      .where(eq(users.uid, uid));
    await db
      .update(authSessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(authSessions.userUid, uid), isNull(authSessions.revokedAt)));
  } catch (error) {
    console.error('Error revoking user sessions:', error);
    throw new Error('Failed to revoke user sessions', { cause: error });
  }
}

export function toUserRecordDto(row: typeof users.$inferSelect): UserRecordDto {
  const canonicalNinStatus =
    row.ninStatus && row.ninStatus !== 'unverified'
      ? (row.ninStatus as UserRecordDto['ninStatus'])
      : 'not_started';
  return {
    uid: row.uid,
    email: row.email,
    name: row.name,
    phone: row.phone || '',
    state: row.state || 'Lagos State',
    preferredDeliveryState: row.preferredDeliveryState ?? null,
    preferredDeliveryCity: row.preferredDeliveryCity ?? null,
    locationSuggestionsEnabled: row.locationSuggestionsEnabled ?? true,
    preferredLocationConfirmedAt: row.preferredLocationConfirmedAt
      ? row.preferredLocationConfirmedAt.toISOString()
      : null,
    role: row.role,
    isSuspended: row.isSuspended || row.restrictionStatus === 'suspended',
    sessionVersion: row.sessionVersion,
    mfaEnabled: row.mfaEnabled,
    isDemo: row.isDemo,
    emailVerified: row.emailVerified,
    phoneVerified: Boolean(row.phoneVerified),
    primaryContactChannel: (row.primaryContactChannel as 'email' | 'phone') || 'email',
    restrictionStatus: (row.restrictionStatus as UserRecordDto['restrictionStatus']) || 'active',
    restrictionReason: row.restrictionReason ?? null,
    birthDay: row.birthDay ?? null,
    birthMonth: row.birthMonth ?? null,
    birthdayOptIn: row.birthdayOptIn,
    marketingOptIn: Boolean(row.marketingOptIn),
    lastBirthdayNotifiedYear: row.lastBirthdayNotifiedYear ?? null,
    ninStatus: canonicalNinStatus,
    ninLast4: row.ninLast4 ?? null,
    ninVerifiedName: row.ninVerifiedName ?? null,
    verifiedLegalName: (row as any).verifiedLegalName ?? row.ninVerifiedName ?? null,
    ninMismatchReported: Boolean((row as any).ninMismatchReported),
    ninMismatchNotes: (row as any).ninMismatchNotes ?? null,
    ninConsentRecordedAt: row.ninConsentRecordedAt ? row.ninConsentRecordedAt.toISOString() : null,
    livenessStatus: (row.livenessStatus as UserRecordDto['livenessStatus']) || 'not_started',
    livenessAvatarConsent: Boolean(row.livenessAvatarConsent),
    faceMatchStatus: (row.faceMatchStatus as UserRecordDto['faceMatchStatus']) || 'not_performed',
    profileAvatarFileId: row.profileAvatarFileId ?? null,
    lastLoginAt: row.lastLoginAt ? row.lastLoginAt.toISOString() : null,
  };
}
