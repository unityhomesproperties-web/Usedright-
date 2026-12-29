import crypto from 'node:crypto';
import { eq, isNull, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { ledgerAccounts, ledgerEntries, ledgerJournals } from '../db/schema.ts';
import { resolveAppEnvironment } from './environment.ts';

export type LedgerJournalType =
  | 'order_capture'
  | 'vendor_settlement'
  | 'refund'
  | 'payout_reserve'
  | 'payout_fee'
  | 'payout_reversal'
  | 'chargeback'
  | 'adjustment';

export interface JournalLineInput {
  id?: string;
  accountId: string;
  accountCode?: string;
  accountType?: string;
  ownerType?: 'platform' | 'vendor';
  ownerId?: string;
  entryType: 'debit' | 'credit';
  category: string;
  amountNaira: number;
  description: string;
  orderId?: string | null;
  parentOrderId?: string | null;
  metadata?: Record<string, unknown>;
}

export interface PostBalancedJournalInput {
  journalId?: string;
  transactionRef: string;
  journalType: LedgerJournalType;
  orderId?: string | null;
  parentOrderId?: string | null;
  description: string;
  metadata?: Record<string, unknown>;
  isDemo: boolean;
  lines: JournalLineInput[];
}

export const SYSTEM_LEDGER_ACCOUNTS = {
  gatewayClearing: {
    id: 'gateway-clearing-ngn',
    accountCode: 'UR-GATEWAY-CLEARING-NGN',
    accountType: 'gateway_clearing',
    ownerType: 'platform' as const,
    ownerId: 'usedright',
  },
  platformFeeRevenue: {
    id: 'platform-fee-acct',
    accountCode: 'UR-PLATFORM-FEE-NGN',
    accountType: 'platform_service_fee',
    ownerType: 'platform' as const,
    ownerId: 'usedright',
  },
  platformDeliverySubsidy: {
    id: 'platform-delivery-subsidy-acct',
    accountCode: 'UR-PLATFORM-DELIVERY-SUBSIDY-NGN',
    accountType: 'platform_delivery_subsidy',
    ownerType: 'platform' as const,
    ownerId: 'usedright',
  },
  customerRefunds: {
    id: 'customer-refunds-acct',
    accountCode: 'UR-CUSTOMER-REFUNDS-NGN',
    accountType: 'customer_refunds',
    ownerType: 'platform' as const,
    ownerId: 'usedright',
  },
  payoutReserve: {
    id: 'payout-reserve-acct',
    accountCode: 'UR-PAYOUT-RESERVE-NGN',
    accountType: 'payout_reserve',
    ownerType: 'platform' as const,
    ownerId: 'usedright',
  },
  gatewayExpense: {
    id: 'gateway-expense-acct',
    accountCode: 'UR-GATEWAY-EXPENSE-NGN',
    accountType: 'gateway_expense',
    ownerType: 'platform' as const,
    ownerId: 'usedright',
  },
};

export function vendorClearingAccountId(vendorId: string): string {
  return `vendor-clearing-${vendorId}`;
}

/**
 * Validate double-entry journal invariant strictly:
 *  - Every positive integer line has a valid debit or credit direction
 *  - At least 2 lines exist (at least one debit and one credit)
 *  - Total debits MUST strictly equal total credits
 */
export function validateBalancedJournalLines(lines: JournalLineInput[]): {
  valid: boolean;
  totalDebitNaira: number;
  totalCreditNaira: number;
  error?: string;
} {
  if (!Array.isArray(lines) || lines.length < 2) {
    return {
      valid: false,
      totalDebitNaira: 0,
      totalCreditNaira: 0,
      error: 'A double-entry journal requires at least 2 balanced lines (debit and credit).',
    };
  }
  let totalDebitNaira = 0;
  let totalCreditNaira = 0;
  let debitCount = 0;
  let creditCount = 0;

  for (const line of lines) {
    const amt = Math.round(Number(line.amountNaira));
    if (!Number.isFinite(amt) || amt <= 0) {
      return {
        valid: false,
        totalDebitNaira,
        totalCreditNaira,
        error: `Journal line for account "${line.accountId}" must have a positive integer amount.`,
      };
    }
    if (line.entryType === 'debit') {
      totalDebitNaira += amt;
      debitCount += 1;
    } else if (line.entryType === 'credit') {
      totalCreditNaira += amt;
      creditCount += 1;
    } else {
      return {
        valid: false,
        totalDebitNaira,
        totalCreditNaira,
        error: `Invalid entryType "${String(line.entryType)}" in journal line.`,
      };
    }
  }

  if (debitCount === 0 || creditCount === 0) {
    return {
      valid: false,
      totalDebitNaira,
      totalCreditNaira,
      error: 'A double-entry journal must contain at least one debit line and one credit line.',
    };
  }

  if (totalDebitNaira !== totalCreditNaira) {
    return {
      valid: false,
      totalDebitNaira,
      totalCreditNaira,
      error: `Unbalanced journal rejected: debits (₦${totalDebitNaira}) != credits (₦${totalCreditNaira}).`,
    };
  }

  return { valid: true, totalDebitNaira, totalCreditNaira };
}

type DbOrTx = Pick<typeof db, 'insert' | 'select' | 'execute'>;

async function ensureLedgerAccountRow(
  executor: DbOrTx,
  line: JournalLineInput
): Promise<void> {
  const sysMatch = Object.values(SYSTEM_LEDGER_ACCOUNTS).find((a) => a.id === line.accountId);
  if (sysMatch) {
    await executor
      .insert(ledgerAccounts)
      .values({
        id: sysMatch.id,
        accountCode: sysMatch.accountCode,
        accountType: sysMatch.accountType,
        ownerType: sysMatch.ownerType,
        ownerId: sysMatch.ownerId,
        currency: 'NGN',
      })
      .onConflictDoNothing();
    return;
  }

  const derivedVendorId =
    line.ownerId ||
    (line.accountId.startsWith('vendor-clearing-')
      ? line.accountId.slice('vendor-clearing-'.length)
      : 'usedright');

  await executor
    .insert(ledgerAccounts)
    .values({
      id: line.accountId,
      accountCode:
        line.accountCode ||
        (line.accountId.startsWith('vendor-clearing-')
          ? `UR-VND-${derivedVendorId.toUpperCase()}`
          : `UR-${line.accountId.toUpperCase()}`),
      accountType: line.accountType || 'vendor_clearing',
      ownerType: line.ownerType || (line.accountId.startsWith('vendor-clearing-') ? 'vendor' : 'platform'),
      ownerId: derivedVendorId,
      currency: 'NGN',
    })
    .onConflictDoNothing();
}

/**
 * Post an atomic, strictly balanced double-entry journal inside an existing
 * Drizzle transaction (or opens a new transaction when called standalone).
 */
export async function postBalancedJournalTx(
  executor: DbOrTx,
  input: PostBalancedJournalInput
): Promise<{
  journalId: string;
  totalDebitNaira: number;
  totalCreditNaira: number;
  duplicate: boolean;
}> {
  const normalizedLines = input.lines
    .map((l) => ({ ...l, amountNaira: Math.round(Number(l.amountNaira)) }))
    .filter((l) => l.amountNaira > 0);

  const check = validateBalancedJournalLines(normalizedLines);
  if (!check.valid) {
    throw new Error(check.error || 'Double-entry journal validation failed.');
  }

  const journalId =
    input.journalId ||
    `jrn-${input.journalType}-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;

  const existingJournal = await executor
    .select({ id: ledgerJournals.id })
    .from(ledgerJournals)
    .where(eq(ledgerJournals.id, journalId))
    .limit(1);
  if (existingJournal[0]) {
    return {
      journalId,
      totalDebitNaira: check.totalDebitNaira,
      totalCreditNaira: check.totalCreditNaira,
      duplicate: true,
    };
  }

  const appEnv = resolveAppEnvironment();

  for (const line of normalizedLines) {
    await ensureLedgerAccountRow(executor, line);
  }

  await executor
    .insert(ledgerJournals)
    .values({
      id: journalId,
      transactionRef: input.transactionRef,
      journalType: input.journalType,
      orderId: input.orderId ?? null,
      parentOrderId: input.parentOrderId ?? null,
      totalDebitNaira: check.totalDebitNaira,
      totalCreditNaira: check.totalCreditNaira,
      currency: 'NGN',
      description: input.description,
      metadata: input.metadata || {},
      environment: appEnv,
      isDemo: input.isDemo,
    })
    .onConflictDoNothing();

  for (let i = 0; i < normalizedLines.length; i++) {
    const line = normalizedLines[i];
    const entryId = line.id || `le-${journalId}-${i + 1}`;
    await executor
      .insert(ledgerEntries)
      .values({
        id: entryId,
        journalId,
        transactionRef: input.transactionRef,
        accountId: line.accountId,
        orderId: line.orderId ?? input.orderId ?? null,
        parentOrderId: line.parentOrderId ?? input.parentOrderId ?? null,
        entryType: line.entryType,
        category: line.category,
        amountNaira: line.amountNaira,
        currency: 'NGN',
        description: line.description,
        metadata: line.metadata || {},
        environment: appEnv,
        isDemo: input.isDemo,
      })
      .onConflictDoNothing();
  }

  return {
    journalId,
    totalDebitNaira: check.totalDebitNaira,
    totalCreditNaira: check.totalCreditNaira,
    duplicate: false,
  };
}

export async function postBalancedJournal(input: PostBalancedJournalInput) {
  return db.transaction(async (tx) => postBalancedJournalTx(tx, input));
}

export async function getDoubleEntryReconciliationStatus(includeDemo = false): Promise<{
  totalJournalsCount: number;
  unbalancedJournalsCount: number;
  balancedEntriesTotalDebitNaira: number;
  balancedEntriesTotalCreditNaira: number;
  isBalanced: boolean;
  legacySingleSidedRowsCount: number;
  legacySingleSidedDemoRowsCount: number;
}> {
  const journalCheck = includeDemo
    ? await db.execute(sql`
        SELECT
          COUNT(*)::int AS total_journals,
          COUNT(*) FILTER (WHERE total_debit_naira <> total_credit_naira)::int AS unbalanced_journals,
          COALESCE(SUM(total_debit_naira), 0)::bigint AS sum_debit,
          COALESCE(SUM(total_credit_naira), 0)::bigint AS sum_credit
        FROM ledger_journals
      `)
    : await db.execute(sql`
        SELECT
          COUNT(*)::int AS total_journals,
          COUNT(*) FILTER (WHERE total_debit_naira <> total_credit_naira)::int AS unbalanced_journals,
          COALESCE(SUM(total_debit_naira), 0)::bigint AS sum_debit,
          COALESCE(SUM(total_credit_naira), 0)::bigint AS sum_credit
        FROM ledger_journals
        WHERE is_demo = false
      `);

  const legacyRows = await db.execute(sql`
    SELECT
      COUNT(*)::int AS total_legacy,
      COUNT(*) FILTER (WHERE is_demo = true)::int AS demo_legacy
    FROM ledger_entries
    WHERE journal_id IS NULL
  `);

  const entryCheck = includeDemo
    ? await db.execute(sql`
        SELECT
          COALESCE(SUM(CASE WHEN entry_type = 'debit' THEN amount_naira ELSE 0 END), 0)::bigint AS line_debit,
          COALESCE(SUM(CASE WHEN entry_type = 'credit' THEN amount_naira ELSE 0 END), 0)::bigint AS line_credit
        FROM ledger_entries
        WHERE journal_id IS NOT NULL
      `)
    : await db.execute(sql`
        SELECT
          COALESCE(SUM(CASE WHEN entry_type = 'debit' THEN amount_naira ELSE 0 END), 0)::bigint AS line_debit,
          COALESCE(SUM(CASE WHEN entry_type = 'credit' THEN amount_naira ELSE 0 END), 0)::bigint AS line_credit
        FROM ledger_entries
        WHERE journal_id IS NOT NULL AND is_demo = false
      `);

  const j = (journalCheck.rows[0] || {}) as Record<string, any>;
  const l = (legacyRows.rows[0] || {}) as Record<string, any>;
  const e = (entryCheck.rows[0] || {}) as Record<string, any>;

  const lineDebit = Number(e.line_debit || 0);
  const lineCredit = Number(e.line_credit || 0);
  const unbalancedJournalsCount = Number(j.unbalanced_journals || 0);

  return {
    totalJournalsCount: Number(j.total_journals || 0),
    unbalancedJournalsCount,
    balancedEntriesTotalDebitNaira: lineDebit,
    balancedEntriesTotalCreditNaira: lineCredit,
    isBalanced: unbalancedJournalsCount === 0 && lineDebit === lineCredit,
    legacySingleSidedRowsCount: Number(l.total_legacy || 0),
    legacySingleSidedDemoRowsCount: Number(l.demo_legacy || 0),
  };
}
