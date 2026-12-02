import crypto from 'node:crypto';
import { Router } from 'express';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import { starterPackItems, starterPacks } from '../../db/schema.ts';
import { ensureDatabaseSeeded } from '../../db/seed.ts';
import {
  requireAuth,
  requireStaffScope,
  resolveVendorOwnerIdForUser,
} from '../../middleware/auth.ts';
import { withDbTransaction } from '../dbTransaction.ts';
import { isDemoAccountEmail, resolveAppEnvironment } from '../environment.ts';
import { hasStaffPermission, isSuperAdminOrOwner } from '../governance.ts';
import { emitRealtimeEvent } from '../realtimeHub.ts';
import {
  appendImmutableAuditLog,
  loadFullMarketplaceState,
  loadStarterPacksWithItems,
  resolveVendorOwnerUidFromState,
} from '../repository.ts';
import { insertNotificationIdempotent } from '../wishlistNotifications.ts';
import { computeStarterPackAvailableStock } from '../../utils/taxonomyAndCompatibility.ts';

export const starterPacksRouter = Router();

const CreateStarterPackSchema = z.object({
  title: z.string().trim().min(4).max(140),
  description: z.string().trim().min(8).max(1200).optional().default(''),
  mainListingId: z.string().min(1).max(120),
  accessories: z
    .array(
      z.object({
        listingId: z.string().min(1).max(120),
        quantity: z.number().int().min(1).max(10).default(1),
      })
    )
    .min(1)
    .max(12),
  packagePriceNaira: z.number().finite().positive().min(1000).max(500_000_000),
  stockQuantity: z.number().int().min(1).max(1000).optional(),
  promoLabel: z.string().trim().min(2).max(40).optional().default('STARTER PACK'),
  isComboDeal: z.boolean().optional().default(false),
  startsAt: z.string().optional().nullable(),
  endsAt: z.string().optional().nullable(),
  status: z.enum(['active', 'paused']).optional().default('active'),
  categoryHint: z.string().max(60).optional(),
});

starterPacksRouter.get('/starter-packs', async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const vendorId = req.query.vendorId ? String(req.query.vendorId).trim() : undefined;
    const category = req.query.category ? String(req.query.category).trim().toLowerCase() : undefined;
    const q = req.query.q ? String(req.query.q).trim().toLowerCase() : undefined;
    const packs = await loadStarterPacksWithItems({ vendorId, activeOnly: true });

    const filtered = packs.filter((p) => {
      if (category && category !== 'all') {
        const hint = String((p.metadata as any)?.categoryHint || p.mainListing?.category || '').toLowerCase();
        if (hint !== category) return false;
      }
      if (q) {
        const hay = `${p.title} ${p.description} ${p.vendorName || ''} ${p.items.map((i) => i.titleSnapshot).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    res.json({ ok: true, starterPacks: filtered });
  } catch (err) {
    console.error('Load starter packs error:', err);
    res.status(500).json({ error: 'Unable to load starter packs.' });
  }
});

starterPacksRouter.get('/starter-packs/:id', async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const all = await loadStarterPacksWithItems({ activeOnly: false });
    const found = all.find((p) => p.id === req.params.id || p.slug === req.params.id);
    if (!found || found.status === 'ended') {
      res.status(404).json({ error: 'Starter Pack not found.' });
      return;
    }
    res.json({ ok: true, starterPack: found });
  } catch (err) {
    console.error('Get starter pack error:', err);
    res.status(500).json({ error: 'Unable to load starter pack details.' });
  }
});

starterPacksRouter.get('/vendor/starter-packs', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const vendorId = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    const isStaff = hasStaffPermission(req.auth!.staffProfile, 'vendor_marketplace', 'view');
    if (!vendorId && !isStaff) {
      res.status(403).json({ error: 'Forbidden: Only authorised vendors may access vendor Starter Packs.' });
      return;
    }
    const targetVendorId = isStaff && req.query.vendorId ? String(req.query.vendorId) : vendorId!;
    const packs = await loadStarterPacksWithItems({ vendorId: targetVendorId, activeOnly: false });

    const packMetrics = new Map<string, { ordersCount: number; revenueNaira: number }>();
    for (const o of state.orders) {
      if (o.vendorId !== targetVendorId) continue;
      for (const item of o.items || []) {
        if (item.starterPackId) {
          const prev = packMetrics.get(item.starterPackId) || { ordersCount: 0, revenueNaira: 0 };
          prev.ordersCount += 1;
          prev.revenueNaira += Math.round(o.itemPrice || 0);
          packMetrics.set(item.starterPackId, prev);
        }
      }
    }

    res.json({
      ok: true,
      starterPacks: packs.map((p) => ({
        ...p,
        ordersCount: packMetrics.get(p.id)?.ordersCount || 0,
        revenueNaira: packMetrics.get(p.id)?.revenueNaira || 0,
      })),
    });
  } catch (err) {
    console.error('Vendor starter packs error:', err);
    res.status(500).json({ error: 'Unable to load your Starter Packs.' });
  }
});

starterPacksRouter.post('/vendor/starter-packs', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const vendorId = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    const isStaff = hasStaffPermission(req.auth!.staffProfile, 'vendor_marketplace', 'manage');

    if (!vendorId && !isStaff) {
      res.status(403).json({
        error: 'Forbidden: Only verified vendors can create Starter Packs. Customers cannot create Starter Packs.',
      });
      return;
    }

    const parsed = CreateStarterPackSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid Starter Pack configuration.',
      });
      return;
    }

    const data = parsed.data;
    const targetVendorId = isStaff && req.body?.vendorId ? String(req.body.vendorId) : vendorId!;
    const vendor = state.vendors.find((v) => v.id === targetVendorId);
    if (!vendor || vendor.isSuspended || (!isStaff && vendor.verificationStatus !== 'Approved')) {
      res.status(403).json({
        error: 'Forbidden: Your vendor store must be approved and active to create Starter Packs.',
      });
      return;
    }

    if (!isStaff && req.body?.vendorId && String(req.body.vendorId) !== targetVendorId) {
      res.status(403).json({
        error: 'Forbidden: Cannot create a Starter Pack under another vendor store.',
      });
      return;
    }

    const listingMap = new Map(state.listings.map((l) => [l.id, l]));
    const mainListing = listingMap.get(data.mainListingId);
    if (!mainListing) {
      res.status(404).json({ error: 'Selected main product was not found in the catalogue.' });
      return;
    }
    if (mainListing.sellerId !== targetVendorId) {
      res.status(403).json({
        error: 'Forbidden: Cross-vendor Starter Pack composition is blocked. Main product must belong to your store.',
      });
      return;
    }

    const uniqueAccIds = new Set<string>();
    const validatedComponents: Array<{
      listingId: string;
      role: 'main_device' | 'accessory';
      quantity: number;
      unitPriceSnapshot: number;
      titleSnapshot: string;
    }> = [
      {
        listingId: mainListing.id,
        role: 'main_device',
        quantity: 1,
        unitPriceSnapshot: Math.round(mainListing.price),
        titleSnapshot: mainListing.title,
      },
    ];

    for (const acc of data.accessories) {
      if (acc.listingId === mainListing.id) {
        res.status(400).json({ error: 'Accessory item cannot duplicate the main product ID.' });
        return;
      }
      if (uniqueAccIds.has(acc.listingId)) {
        res.status(400).json({ error: 'Duplicate accessory listing IDs are not allowed in one Starter Pack.' });
        return;
      }
      uniqueAccIds.add(acc.listingId);
      const compListing = listingMap.get(acc.listingId);
      if (!compListing) {
        res.status(404).json({ error: `Component listing "${acc.listingId}" was not found.` });
        return;
      }
      if (compListing.sellerId !== targetVendorId) {
        res.status(403).json({
          error: `Forbidden: Cross-vendor product "${compListing.title}" belongs to another vendor and cannot be added to your Starter Pack.`,
        });
        return;
      }
      validatedComponents.push({
        listingId: compListing.id,
        role: 'accessory',
        quantity: Math.max(1, acc.quantity),
        unitPriceSnapshot: Math.round(compListing.price),
        titleSnapshot: compListing.title,
      });
    }

    const combinedIndividualPriceNaira = validatedComponents.reduce(
      (sum, c) => sum + c.unitPriceSnapshot * c.quantity,
      0
    );
    const packagePriceNaira = Math.round(data.packagePriceNaira);
    if (packagePriceNaira > combinedIndividualPriceNaira) {
      res.status(400).json({
        error: `Package price (₦${packagePriceNaira.toLocaleString()}) cannot exceed the combined individual price (₦${combinedIndividualPriceNaira.toLocaleString()}).`,
      });
      return;
    }

    const stockById: Record<string, number> = {};
    for (const l of state.listings) {
      stockById[l.id] = l.status === 'Active' ? Math.max(0, l.stockQuantity ?? l.totalStock ?? 0) : 0;
    }
    const componentAvailable = computeStarterPackAvailableStock(
      validatedComponents.map((c) => ({ listingId: c.listingId, quantity: c.quantity })),
      stockById
    );
    if (componentAvailable <= 0) {
      res.status(409).json({
        error: 'Cannot publish Starter Pack because one or more selected components currently have zero active stock.',
      });
      return;
    }

    const desiredStock = data.stockQuantity
      ? Math.min(data.stockQuantity, componentAvailable)
      : componentAvailable;

    const packId = `sp-${Date.now()}-${crypto.randomInt(100, 999)}`;
    const slugBase = data.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48);
    const slug = `${slugBase}-${crypto.randomInt(100, 999)}`;
    const isDemo = Boolean(req.auth!.user.isDemo || isDemoAccountEmail(req.auth!.user.email) || vendor.id.startsWith('vendor-'));
    const promoLabel = data.isComboDeal ? 'COMBO DEAL' : data.promoLabel || 'STARTER PACK';

    await withDbTransaction(async (tx) => {
      await tx.insert(starterPacks).values({
        id: packId,
        vendorId: targetVendorId,
        slug,
        title: data.title,
        description: data.description || '',
        mainListingId: mainListing.id,
        packagePriceNaira,
        combinedIndividualPriceNaira,
        stockQuantity: desiredStock,
        promoLabel,
        status: data.status,
        startsAt: data.startsAt ? new Date(data.startsAt) : null,
        endsAt: data.endsAt ? new Date(data.endsAt) : null,
        metadata: {
          categoryHint: data.categoryHint || mainListing.category,
          isComboDeal: Boolean(data.isComboDeal),
        },
        isDemo,
        environment: resolveAppEnvironment(),
      });

      for (let i = 0; i < validatedComponents.length; i++) {
        const comp = validatedComponents[i];
        await tx.insert(starterPackItems).values({
          id: `spi-${packId}-${i + 1}`,
          starterPackId: packId,
          listingId: comp.listingId,
          componentRole: comp.role,
          quantity: comp.quantity,
          unitPriceSnapshot: comp.unitPriceSnapshot,
          titleSnapshot: comp.titleSnapshot,
        });
      }
    });

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: req.auth!.user.role,
      actorType: isStaff ? 'staff' : 'vendor',
      department: 'vendor_marketplace',
      action: 'starter_pack_created',
      targetType: 'starter_pack',
      targetId: packId,
      afterState: {
        vendorId: targetVendorId,
        title: data.title,
        packagePriceNaira,
        combinedIndividualPriceNaira,
        componentCount: validatedComponents.length,
        status: data.status,
      },
      reason: 'Vendor created verified single-store Starter Pack.',
    });

    emitRealtimeEvent({
      eventType: 'listing.updated',
      broadcastAll: true,
      payload: { starterPackId: packId, vendorId: targetVendorId, action: 'created' },
    });

    const createdList = await loadStarterPacksWithItems({ vendorId: targetVendorId, activeOnly: false });
    const created = createdList.find((p) => p.id === packId);

    res.status(201).json({ ok: true, starterPack: created });
  } catch (err) {
    console.error('Create starter pack error:', err);
    res.status(500).json({ error: 'Unable to create Starter Pack.' });
  }
});

starterPacksRouter.patch('/vendor/starter-packs/:id', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const vendorId = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    const isStaff = hasStaffPermission(req.auth!.staffProfile, 'vendor_marketplace', 'manage');
    const existingRows = await db
      .select()
      .from(starterPacks)
      .where(eq(starterPacks.id, req.params.id))
      .limit(1);
    const existing = existingRows[0];
    if (!existing) {
      res.status(404).json({ error: 'Starter Pack not found.' });
      return;
    }
    if (!isStaff && vendorId !== existing.vendorId) {
      res.status(403).json({ error: 'Forbidden: Only the owning vendor may modify this Starter Pack.' });
      return;
    }

    const patchSchema = z.object({
      title: z.string().trim().min(4).max(140).optional(),
      description: z.string().trim().max(1200).optional(),
      packagePriceNaira: z.number().finite().positive().min(1000).max(500_000_000).optional(),
      stockQuantity: z.number().int().min(0).max(1000).optional(),
      promoLabel: z.string().trim().min(2).max(40).optional(),
      status: z.enum(['active', 'paused', 'ended']).optional(),
    });
    const parsed = patchSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid Starter Pack update payload.' });
      return;
    }

    const nextPrice = parsed.data.packagePriceNaira
      ? Math.round(parsed.data.packagePriceNaira)
      : existing.packagePriceNaira;
    if (nextPrice > existing.combinedIndividualPriceNaira) {
      res.status(400).json({ error: 'Package price cannot exceed combined individual price.' });
      return;
    }

    await db
      .update(starterPacks)
      .set({
        ...(parsed.data.title ? { title: parsed.data.title } : {}),
        ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
        packagePriceNaira: nextPrice,
        ...(parsed.data.stockQuantity !== undefined ? { stockQuantity: parsed.data.stockQuantity } : {}),
        ...(parsed.data.promoLabel ? { promoLabel: parsed.data.promoLabel } : {}),
        ...(parsed.data.status ? { status: parsed.data.status } : {}),
        updatedAt: new Date(),
      })
      .where(eq(starterPacks.id, existing.id));

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: req.auth!.user.role,
      actorType: isStaff ? 'staff' : 'vendor',
      department: 'vendor_marketplace',
      action: 'starter_pack_updated',
      targetType: 'starter_pack',
      targetId: existing.id,
      beforeState: {
        title: existing.title,
        packagePriceNaira: existing.packagePriceNaira,
        status: existing.status,
      },
      afterState: {
        title: parsed.data.title || existing.title,
        packagePriceNaira: nextPrice,
        status: parsed.data.status || existing.status,
      },
      reason: 'Vendor updated Starter Pack configuration (accepted prior order snapshots remain unchanged).',
    });

    const refreshed = await loadStarterPacksWithItems({ vendorId: existing.vendorId, activeOnly: false });
    res.json({ ok: true, starterPack: refreshed.find((p) => p.id === existing.id) });
  } catch (err) {
    console.error('Update starter pack error:', err);
    res.status(500).json({ error: 'Unable to update Starter Pack.' });
  }
});

starterPacksRouter.get(
  '/admin/starter-packs',
  requireStaffScope('vendor_marketplace', 'view'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const [allPacks, state] = await Promise.all([
        loadStarterPacksWithItems({ activeOnly: false }),
        loadFullMarketplaceState(),
      ]);

      const statsByPack = new Map<string, { ordersCount: number; revenueNaira: number; complaintsCount: number }>();
      for (const o of state.orders) {
        const packIds = new Set((o.items || []).map((i) => i.starterPackId).filter((v): v is string => Boolean(v)));
        for (const pid of packIds) {
          const cur = statsByPack.get(pid) || { ordersCount: 0, revenueNaira: 0, complaintsCount: 0 };
          cur.ordersCount += 1;
          cur.revenueNaira += Math.round(o.itemPrice || 0);
          if (state.disputes.some((d) => d.orderId === o.id)) {
            cur.complaintsCount += 1;
          }
          statsByPack.set(pid, cur);
        }
      }

      const enriched = allPacks.map((p) => ({
        ...p,
        ordersCount: statsByPack.get(p.id)?.ordersCount || 0,
        revenueNaira: statsByPack.get(p.id)?.revenueNaira || 0,
        complaintsCount: statsByPack.get(p.id)?.complaintsCount || 0,
      }));

      res.json({
        ok: true,
        summary: {
          total: enriched.length,
          active: enriched.filter((p) => p.status === 'active').length,
          paused: enriched.filter((p) => p.status === 'paused').length,
          ended: enriched.filter((p) => p.status === 'ended').length,
          flagged: enriched.filter((p) => p.status === 'flagged' || Boolean(p.flagReason)).length,
        },
        starterPacks: enriched,
      });
    } catch (err) {
      console.error('Admin starter packs overview error:', err);
      res.status(500).json({ error: 'Unable to load admin Starter Packs overview.' });
    }
  }
);

starterPacksRouter.post(
  '/admin/starter-packs/:id/moderate',
  requireStaffScope('vendor_marketplace', 'manage'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const schema = z.object({
        status: z.enum(['active', 'paused', 'ended', 'flagged']),
        reason: z.string().trim().min(5).max(800),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Provide status and audit reason (5+ chars).' });
        return;
      }

      const rows = await db
        .select()
        .from(starterPacks)
        .where(eq(starterPacks.id, req.params.id))
        .limit(1);
      const existing = rows[0];
      if (!existing) {
        res.status(404).json({ error: 'Starter Pack not found.' });
        return;
      }

      const flagReason =
        parsed.data.status === 'flagged' || parsed.data.status === 'paused'
          ? parsed.data.reason
          : null;

      await db
        .update(starterPacks)
        .set({
          status: parsed.data.status,
          flagReason,
          updatedAt: new Date(),
        })
        .where(eq(starterPacks.id, existing.id));

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        actorType: 'staff',
        department: 'vendor_marketplace',
        action: `starter_pack_moderated_${parsed.data.status}`,
        targetType: 'starter_pack',
        targetId: existing.id,
        beforeState: { status: existing.status, flagReason: existing.flagReason },
        afterState: { status: parsed.data.status, flagReason },
        reason: parsed.data.reason,
      });

      const state = await loadFullMarketplaceState();
      const vendorUid = resolveVendorOwnerUidFromState(existing.vendorId, state.vendors as any);
      await insertNotificationIdempotent({
        recipientUid: vendorUid,
        recipientRole: 'vendor',
        title: `Starter Pack status update: ${existing.title}`,
        message: `UrPlug Marketplace Admin updated "${existing.title}" to ${parsed.data.status}. Note: ${parsed.data.reason}`,
        type: 'verification',
        category: 'verification',
        vendorId: existing.vendorId,
        dedupKey: `sp-mod-${existing.id}-${parsed.data.status}-${Date.now()}`,
      });

      emitRealtimeEvent({
        eventType: 'listing.updated',
        broadcastAll: true,
        payload: { starterPackId: existing.id, status: parsed.data.status },
      });

      res.json({ ok: true, id: existing.id, status: parsed.data.status, flagReason });
    } catch (err) {
      console.error('Admin moderate starter pack error:', err);
      res.status(500).json({ error: 'Unable to moderate Starter Pack.' });
    }
  }
);
