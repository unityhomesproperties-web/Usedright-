import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_ROLE_PRESETS,
  CANONICAL_NINE_ROLE_IDS,
  canCheckerDecideApproval,
  createFullPermissionsMap,
  DEFAULT_MAKER_CHECKER_THRESHOLDS,
  formatHonestPaymentHoldLabel,
  getAccessibleDepartments,
  hasGranularCapability,
  hasStaffPermission,
  inferRolePresetFromProfile,
  MakerCheckerApprovalItem,
  maskEmailAddress,
  maskSecretTail,
  requiresMakerChecker,
  sanitizeVendorSensitiveFields,
  StaffProfileDto,
} from './governance.ts';

const financeMakerProfile: StaffProfileDto = {
  userUid: 'staff-finance-maker',
  email: 'staff-finance@usedright.demo',
  fullName: 'Tunde Balogun (Finance Analyst)',
  hierarchyRole: 'department_staff',
  rolePreset: 'finance_maker',
  departments: ['finance_payments'],
  permissions: {
    finance_payments: { view: true, manage: true, approve: false, viewSensitive: false },
  },
  isActive: true,
  mfaRequired: true,
  createdBy: 'platform_owner',
};

const financeCheckerProfile: StaffProfileDto = {
  userUid: 'staff-finance-checker',
  email: 'staff-finance-checker@usedright.demo',
  fullName: 'Chidinma Okafor (Finance Lead)',
  hierarchyRole: 'department_staff',
  rolePreset: 'finance_checker',
  departments: ['finance_payments'],
  permissions: {
    finance_payments: { view: true, manage: true, approve: true, viewSensitive: true },
  },
  isActive: true,
  mfaRequired: true,
  createdBy: 'platform_owner',
};

const superAdminProfile: StaffProfileDto = {
  userUid: 'admin-super-1',
  email: 'admin@usedright.demo',
  fullName: 'Adaobi Nwosu (Super Admin)',
  hierarchyRole: 'super_admin',
  rolePreset: 'super_admin',
  departments: ['vendor_marketplace', 'orders_operations', 'finance_payments', 'support_disputes', 'technical_platform'],
  permissions: createFullPermissionsMap(),
  isActive: true,
  mfaRequired: true,
  createdBy: 'system',
};

describe('UrPlug Governance & 9-Role RBAC Engine', () => {
  it('defines all 9 canonical admin roles with strict granular permission enforcement', () => {
    assert.equal(CANONICAL_NINE_ROLE_IDS.length, 9);
    for (const roleId of CANONICAL_NINE_ROLE_IDS) {
      assert.ok(ADMIN_ROLE_PRESETS[roleId], `Missing role preset: ${roleId}`);
    }

    assert.equal(inferRolePresetFromProfile(financeMakerProfile), 'finance_maker');
    assert.equal(inferRolePresetFromProfile(financeCheckerProfile), 'finance_checker');
    assert.equal(hasGranularCapability(financeMakerProfile, 'release'), false);
    assert.equal(hasGranularCapability(financeMakerProfile, 'approve'), false);
    assert.equal(hasGranularCapability(financeCheckerProfile, 'release'), true);
    assert.equal(hasGranularCapability(financeCheckerProfile, 'approve'), true);

    const auditor: StaffProfileDto = {
      userUid: 'staff-auditor-1',
      email: 'staff-auditor@usedright.demo',
      fullName: 'Halima Yusuf',
      hierarchyRole: 'department_staff',
      rolePreset: 'read_only_auditor',
      departments: [...ADMIN_ROLE_PRESETS.read_only_auditor.departments],
      permissions: ADMIN_ROLE_PRESETS.read_only_auditor.permissions,
      isActive: true,
      mfaRequired: true,
      createdBy: 'system',
    };
    assert.equal(hasGranularCapability(auditor, 'view'), true);
    assert.equal(hasGranularCapability(auditor, 'edit'), false);
    assert.equal(hasGranularCapability(auditor, 'approve'), false);
    assert.equal(hasGranularCapability(auditor, 'release'), false);
  });

  it('enforces granular department scoping and blocks cross-department unauthorized access', () => {
    assert.equal(hasStaffPermission(financeMakerProfile, 'finance_payments', 'view'), true);
    assert.equal(hasStaffPermission(financeMakerProfile, 'finance_payments', 'manage'), true);
    assert.equal(hasStaffPermission(financeMakerProfile, 'finance_payments', 'approve'), false);
    assert.equal(hasStaffPermission(financeMakerProfile, 'finance_payments', 'viewSensitive'), false);
    assert.equal(hasStaffPermission(financeMakerProfile, 'vendor_marketplace', 'view'), false);
    assert.deepEqual(getAccessibleDepartments(financeMakerProfile), ['finance_payments']);

    // Suspended or inactive profile loses all capabilities immediately
    const suspended = { ...financeCheckerProfile, isActive: false };
    assert.equal(hasStaffPermission(suspended, 'finance_payments', 'approve'), false);
    assert.deepEqual(getAccessibleDepartments(suspended), []);

    // Super admin has all 5 department scopes
    assert.equal(getAccessibleDepartments(superAdminProfile).length, 5);
    assert.equal(hasStaffPermission(superAdminProfile, 'technical_platform', 'viewSensitive'), true);
  });

  it('triggers Maker-Checker based on configurable Naira thresholds and high-risk action rules', () => {
    const settlement = requiresMakerChecker({
      actionType: 'settlement_release',
      amountNaira: 150_000,
      thresholds: DEFAULT_MAKER_CHECKER_THRESHOLDS,
    });
    assert.equal(settlement.required, true);

    const lowRefund = requiresMakerChecker({
      actionType: 'refund_issue',
      amountNaira: 25_000,
      thresholds: DEFAULT_MAKER_CHECKER_THRESHOLDS,
    });
    assert.equal(lowRefund.required, false);

    const highRefund = requiresMakerChecker({
      actionType: 'refund_issue',
      amountNaira: 85_000,
      thresholds: DEFAULT_MAKER_CHECKER_THRESHOLDS,
    });
    assert.equal(highRefund.required, true);

    const feeEdit = requiresMakerChecker({
      actionType: 'fee_config_change',
      thresholds: DEFAULT_MAKER_CHECKER_THRESHOLDS,
    });
    assert.equal(feeEdit.required, true);
  });

  it('strictly blocks Maker self-approval and enforces department Checker permissions', () => {
    const pendingItem: MakerCheckerApprovalItem = {
      id: 'mc-1',
      actionType: 'settlement_release',
      department: 'finance_payments',
      targetType: 'payment_hold',
      targetId: 'hold-1',
      makerUid: 'staff-finance-checker',
      makerName: 'Chidinma Okafor',
      makerRole: 'department_staff',
      status: 'pending',
      amountNaira: 240_000,
      beforeState: { status: 'Payment Approved for Release' },
      afterState: { status: 'Settled' },
      reason: '24h inspection period elapsed cleanly',
      supportingData: {},
      createdAt: new Date().toISOString(),
    };

    // Even a staff member with approve=true CANNOT approve their own submission
    const selfDecision = canCheckerDecideApproval({
      approval: pendingItem,
      checkerUid: 'staff-finance-checker',
      checkerProfile: financeCheckerProfile,
    });
    assert.equal(selfDecision.allowed, false);
    assert.match(selfDecision.reason || '', /Self-approval is strictly blocked/i);

    // A maker without approve capability cannot approve another person's submission
    const noApproveDecision = canCheckerDecideApproval({
      approval: { ...pendingItem, makerUid: 'other-maker' },
      checkerUid: financeMakerProfile.userUid,
      checkerProfile: financeMakerProfile,
    });
    assert.equal(noApproveDecision.allowed, false);

    // Super Admin (different UID) can approve
    const validDecision = canCheckerDecideApproval({
      approval: pendingItem,
      checkerUid: superAdminProfile.userUid,
      checkerProfile: superAdminProfile,
    });
    assert.equal(validDecision.allowed, true);
  });

  it('masks sensitive KYC and payout bank digits unless explicit viewSensitive reveal is requested', () => {
    assert.equal(maskSecretTail('0123456789', 4), '******6789');
    assert.equal(maskEmailAddress('ayodele@usedright.ng'), 'a*****e@usedright.ng');

    const vendor = {
      id: 'v-1',
      name: 'Prime Mobile Store',
      cacNumber: 'RC-8839201',
      payoutBankAccount: {
        bankName: 'GTBank',
        accountNumber: '0123458901',
        accountName: 'Prime Mobile Ltd',
      },
      kycDocuments: {
        idType: 'NIN',
        idNumber: '44920192831',
        files: ['nin-front.jpg', 'cac-cert.pdf'],
      },
    };

    const masked = sanitizeVendorSensitiveFields(vendor, false);
    assert.equal(masked.payoutBankAccount.accountNumber, '******8901');
    assert.equal((masked.payoutBankAccount as any).isMasked, true);
    assert.equal((masked.kycDocuments as any).idNumber, undefined);
    assert.equal((masked.kycDocuments as any).idNumberMasked, '*******2831');

    const unmasked = sanitizeVendorSensitiveFields(vendor, true);
    assert.equal(unmasked.payoutBankAccount.accountNumber, '0123458901');
    assert.equal((unmasked.kycDocuments as any).idNumber, '44920192831');
  });

  it('uses honest payment hold wording without claiming unsupported legal escrow trust custody', () => {
    const label = formatHonestPaymentHoldLabel('Inspection Period Active');
    assert.doesNotMatch(label, /legal escrow trust/i);
    assert.match(label, /Paystack|Platform/i);
  });
});
