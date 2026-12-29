export type DepartmentScope =
  | 'vendor_marketplace'
  | 'orders_operations'
  | 'finance_payments'
  | 'support_disputes'
  | 'technical_platform';

export type StaffHierarchyRole = 'platform_owner' | 'super_admin' | 'department_staff';

export type AdminRolePresetId =
  | 'super_admin'
  | 'vendor_verification'
  | 'identity_officer'
  | 'legal_content_admin'
  | 'operations'
  | 'finance_maker'
  | 'finance_checker'
  | 'customer_support'
  | 'risk_fraud'
  | 'read_only_auditor'
  | 'technical_platform'
  | 'finance';

export type GranularCapability =
  | 'view'
  | 'create'
  | 'edit'
  | 'approve'
  | 'reject'
  | 'suspend'
  | 'refund'
  | 'release'
  | 'export'
  | 'investigate'
  | 'configure';

export type AdminSectionId =
  | 'overview'
  | 'customers'
  | 'vendors'
  | 'verifications'
  | 'legal_documents'
  | 'editorial'
  | 'catalogue'
  | 'orders'
  | 'disputes'
  | 'finance'
  | 'promotions'
  | 'reviews'
  | 'notifications'
  | 'activity'
  | 'investigations'
  | 'staff';

export interface DepartmentPermissions {
  view: boolean;
  manage: boolean;
  approve: boolean;
  viewSensitive: boolean;
}

export type PermissionLevel = keyof DepartmentPermissions;

export type StaffPermissionsMap = Partial<Record<DepartmentScope, DepartmentPermissions>>;

export interface StaffProfileDto {
  userUid: string;
  email: string;
  fullName: string;
  hierarchyRole: StaffHierarchyRole;
  rolePreset?: AdminRolePresetId;
  departments: DepartmentScope[];
  permissions: StaffPermissionsMap;
  isActive: boolean;
  mfaRequired: boolean;
  createdBy: string;
  updatedAt?: string;
}

export interface MakerCheckerThresholds {
  settlementReleaseNaira: number;
  refundNaira: number;
  manualAdjustmentNaira: number;
  alwaysRequireForSettlement: boolean;
  alwaysRequireFeeChanges: boolean;
  alwaysRequireBankAccountChanges: boolean;
  alwaysRequireRoleElevations: boolean;
  alwaysRequireHighRiskVendorActions: boolean;
  alwaysRequirePiiSensitiveReveal: boolean;
  updatedBy: string;
  updatedAt: string;
}

export type GovernanceActionType =
  | 'settlement_release'
  | 'refund_issue'
  | 'manual_financial_adjustment'
  | 'fee_config_change'
  | 'delivery_config_change'
  | 'vendor_bank_change'
  | 'vendor_verification'
  | 'vendor_suspend'
  | 'listing_verification_override'
  | 'delivery_otp_override'
  | 'dispute_resolve'
  | 'warranty_claim_override'
  | 'moderation_suspend'
  | 'policy_publish'
  | 'staff_permission_change'
  | 'threshold_change'
  | 'sensitive_pii_reveal'
  | 'vendor_reserve_create';

export interface MakerCheckerApprovalItem {
  id: string;
  actionType: GovernanceActionType;
  department: DepartmentScope;
  targetType: string;
  targetId: string;
  makerUid: string;
  makerName: string;
  makerRole: string;
  checkerUid?: string | null;
  checkerName?: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  amountNaira: number;
  beforeState: Record<string, unknown> | null;
  afterState: Record<string, unknown> | null;
  reason: string;
  supportingData: Record<string, unknown>;
  decisionNote?: string | null;
  createdAt: string;
  decidedAt?: string | null;
}

export const PLATFORM_OWNER_EMAIL = 'ayodeleolayinka57@gmail.com';

export const DEPARTMENT_LABELS: Record<
  DepartmentScope,
  { label: string; shortLabel: string; description: string }
> = {
  vendor_marketplace: {
    label: 'Vendor & Marketplace',
    shortLabel: 'Vendors & Catalogue',
    description:
      'Vendor onboarding, KYC review, Origin Verified listings, and catalogue moderation.',
  },
  orders_operations: {
    label: 'Orders & Operations',
    shortLabel: 'Orders & Delivery',
    description:
      'Sub-order fulfillment, dispatch tracking, PIN overrides, delivery problem reports, and failed attempts.',
  },
  finance_payments: {
    label: 'Finance & Payments',
    shortLabel: 'Finance & Payouts',
    description:
      'Platform/Bachs payment ledger, fee governance (0.3% min ₦500 / max ₦1,200 customer, 0.5% min ₦500 / max ₦1,800 vendor ceilings), daily batch payouts, refunds, and holds.',
  },
  support_disputes: {
    label: 'Customer Service & Disputes',
    shortLabel: 'Support & Disputes',
    description:
      'Transaction chat oversight, dispute resolution, warranty claims, recipient complaints, and chat safety.',
  },
  technical_platform: {
    label: 'Technical & Platform',
    shortLabel: 'Tech & Policies',
    description:
      'Platform policies, delivery/inspection/warranty configs, payment webhook health, and security telemetry.',
  },
};

export const ALL_DEPARTMENTS: DepartmentScope[] = [
  'vendor_marketplace',
  'orders_operations',
  'finance_payments',
  'support_disputes',
  'technical_platform',
];

export const FULL_DEPARTMENT_PERMISSIONS: DepartmentPermissions = {
  view: true,
  manage: true,
  approve: true,
  viewSensitive: true,
};

export function createFullPermissionsMap(): Record<DepartmentScope, DepartmentPermissions> {
  return {
    vendor_marketplace: { ...FULL_DEPARTMENT_PERMISSIONS },
    orders_operations: { ...FULL_DEPARTMENT_PERMISSIONS },
    finance_payments: { ...FULL_DEPARTMENT_PERMISSIONS },
    support_disputes: { ...FULL_DEPARTMENT_PERMISSIONS },
    technical_platform: { ...FULL_DEPARTMENT_PERMISSIONS },
  };
}

export const DEFAULT_MAKER_CHECKER_THRESHOLDS: MakerCheckerThresholds = {
  settlementReleaseNaira: 100_000,
  refundNaira: 50_000,
  manualAdjustmentNaira: 1,
  alwaysRequireForSettlement: true,
  alwaysRequireFeeChanges: true,
  alwaysRequireBankAccountChanges: true,
  alwaysRequireRoleElevations: true,
  alwaysRequireHighRiskVendorActions: true,
  alwaysRequirePiiSensitiveReveal: false,
  updatedBy: 'system',
  updatedAt: new Date('2026-01-01T00:00:00.000Z').toISOString(),
};

export interface AdminRolePresetDefinition {
  id: AdminRolePresetId;
  label: string;
  description: string;
  hierarchyRole: StaffHierarchyRole;
  departments: DepartmentScope[];
  permissions: StaffPermissionsMap;
  allowedSections: AdminSectionId[];
  isReadOnly: boolean;
}

export const ALL_ADMIN_SECTIONS: AdminSectionId[] = [
  'overview',
  'customers',
  'vendors',
  'verifications',
  'legal_documents',
  'editorial',
  'catalogue',
  'orders',
  'disputes',
  'finance',
  'promotions',
  'reviews',
  'notifications',
  'activity',
  'investigations',
  'staff',
];

export const GRANULAR_CAPABILITY_LABELS: Array<{
  key: GranularCapability;
  label: string;
}> = [
  { key: 'view', label: 'View' },
  { key: 'create', label: 'Create' },
  { key: 'edit', label: 'Edit' },
  { key: 'approve', label: 'Approve' },
  { key: 'reject', label: 'Reject' },
  { key: 'suspend', label: 'Suspend' },
  { key: 'refund', label: 'Refund' },
  { key: 'release', label: 'Release' },
  { key: 'export', label: 'Export' },
  { key: 'investigate', label: 'Investigate' },
  { key: 'configure', label: 'Configure' },
];

export const CANONICAL_NINE_ROLE_IDS: AdminRolePresetId[] = [
  'super_admin',
  'vendor_verification',
  'operations',
  'finance_maker',
  'finance_checker',
  'customer_support',
  'risk_fraud',
  'read_only_auditor',
  'technical_platform',
];

export const ALL_GRANULAR_CAPABILITIES: GranularCapability[] = [
  'view',
  'create',
  'edit',
  'approve',
  'reject',
  'suspend',
  'refund',
  'release',
  'export',
  'investigate',
  'configure',
];

export const ADMIN_ROLE_PRESETS: Record<
  AdminRolePresetId,
  AdminRolePresetDefinition & { granularCapabilities: GranularCapability[] }
> = {
  super_admin: {
    id: 'super_admin',
    label: 'Super Admin',
    description: 'Full cross-department operational authority, RBAC matrix, and governance policy control.',
    hierarchyRole: 'super_admin',
    departments: [...ALL_DEPARTMENTS],
    permissions: createFullPermissionsMap(),
    allowedSections: [...ALL_ADMIN_SECTIONS],
    granularCapabilities: [...ALL_GRANULAR_CAPABILITIES],
    isReadOnly: false,
  },
  vendor_verification: {
    id: 'vendor_verification',
    label: 'Vendor Verification Admin',
    description: 'Manual CAC & social-media application review, supporting docs, and vendor approval/request-info.',
    hierarchyRole: 'department_staff',
    departments: ['vendor_marketplace'],
    permissions: {
      vendor_marketplace: { view: true, manage: true, approve: true, viewSensitive: false },
    },
    allowedSections: [
      'overview',
      'vendors',
      'verifications',
      'catalogue',
      'promotions',
      'reviews',
      'activity',
    ],
    granularCapabilities: ['view', 'create', 'edit', 'approve', 'reject', 'suspend', 'investigate'],
    isReadOnly: false,
  },
  identity_officer: {
    id: 'identity_officer',
    label: 'Identity Verification Officer',
    description: 'Dedicated high-sensitivity identity review: masked NIN by default, reasoned NIN reveal, and liveness/biometric checks.',
    hierarchyRole: 'department_staff',
    departments: ['vendor_marketplace', 'support_disputes'],
    permissions: {
      vendor_marketplace: { view: true, manage: true, approve: false, viewSensitive: true },
      support_disputes: { view: true, manage: false, approve: false, viewSensitive: true },
    },
    allowedSections: [
      'overview',
      'verifications',
      'investigations',
      'activity',
    ],
    granularCapabilities: ['view', 'investigate', 'edit'],
    isReadOnly: false,
  },
  legal_content_admin: {
    id: 'legal_content_admin',
    label: 'Legal / Content Admin',
    description: 'Draft, preview, publish, and archive versioned UrPlug legal agreements, notices, and privacy rights requests.',
    hierarchyRole: 'department_staff',
    departments: ['technical_platform'],
    permissions: {
      technical_platform: { view: true, manage: true, approve: true, viewSensitive: false },
    },
    allowedSections: ['overview', 'legal_documents', 'editorial', 'activity'],
    granularCapabilities: ['view', 'create', 'edit', 'approve', 'configure'],
    isReadOnly: false,
  },
  operations: {
    id: 'operations',
    label: 'Operations',
    description: 'Sub-order fulfillment, dispatch SLA tracking, PIN verification oversight, and logistics queues.',
    hierarchyRole: 'department_staff',
    departments: ['orders_operations', 'vendor_marketplace'],
    permissions: {
      orders_operations: { view: true, manage: true, approve: true, viewSensitive: false },
      vendor_marketplace: { view: true, manage: false, approve: false, viewSensitive: false },
    },
    allowedSections: ['overview', 'vendors', 'catalogue', 'orders', 'disputes', 'promotions', 'activity'],
    granularCapabilities: ['view', 'edit', 'approve', 'reject', 'export'],
    isReadOnly: false,
  },
  finance_maker: {
    id: 'finance_maker',
    label: 'Finance Analyst (Maker)',
    description: 'Initiates settlement releases, refunds, bank updates, and reconciles Bachs/double-entry ledger.',
    hierarchyRole: 'department_staff',
    departments: ['finance_payments'],
    permissions: {
      finance_payments: { view: true, manage: true, approve: false, viewSensitive: false },
    },
    allowedSections: ['overview', 'vendors', 'orders', 'finance', 'activity'],
    granularCapabilities: ['view', 'create', 'edit', 'refund', 'export'],
    isReadOnly: false,
  },
  finance_checker: {
    id: 'finance_checker',
    label: 'Finance Lead (Checker)',
    description: 'Dual-control second approver for settlements, refunds, fee governance, and Bachs reconciliation.',
    hierarchyRole: 'department_staff',
    departments: ['finance_payments'],
    permissions: {
      finance_payments: { view: true, manage: true, approve: true, viewSensitive: true },
    },
    allowedSections: ['overview', 'vendors', 'orders', 'finance', 'activity'],
    granularCapabilities: ['view', 'create', 'edit', 'approve', 'reject', 'refund', 'release', 'export'],
    isReadOnly: false,
  },
  finance: {
    id: 'finance',
    label: 'Finance (Legacy)',
    description: 'Payment holds ledger, Maker-Checker settlements, refunds, Bachs reconciliation, and webhooks.',
    hierarchyRole: 'department_staff',
    departments: ['finance_payments'],
    permissions: {
      finance_payments: { view: true, manage: true, approve: true, viewSensitive: true },
    },
    allowedSections: ['overview', 'vendors', 'orders', 'finance', 'activity'],
    granularCapabilities: ['view', 'create', 'edit', 'approve', 'reject', 'refund', 'release', 'export'],
    isReadOnly: false,
  },
  customer_support: {
    id: 'customer_support',
    label: 'Customer Support',
    description: 'Customer dossiers, order timelines, disputes, warranty claims, reviews, and audited case chat.',
    hierarchyRole: 'department_staff',
    departments: ['support_disputes', 'orders_operations'],
    permissions: {
      support_disputes: { view: true, manage: true, approve: true, viewSensitive: false },
      orders_operations: { view: true, manage: false, approve: false, viewSensitive: false },
    },
    allowedSections: [
      'overview',
      'customers',
      'orders',
      'disputes',
      'reviews',
      'notifications',
      'investigations',
    ],
    granularCapabilities: ['view', 'create', 'edit', 'approve', 'reject', 'investigate'],
    isReadOnly: false,
  },
  risk_fraud: {
    id: 'risk_fraud',
    label: 'Risk & Fraud',
    description: 'Duplicate NIN alerts, off-platform bypass flags, account restrictions, and audited investigation cases.',
    hierarchyRole: 'department_staff',
    departments: ['support_disputes', 'vendor_marketplace', 'technical_platform'],
    permissions: {
      support_disputes: { view: true, manage: true, approve: false, viewSensitive: true },
      vendor_marketplace: { view: true, manage: true, approve: false, viewSensitive: true },
      technical_platform: { view: true, manage: false, approve: false, viewSensitive: false },
    },
    allowedSections: [
      'overview',
      'customers',
      'vendors',
      'verifications',
      'disputes',
      'activity',
      'investigations',
    ],
    granularCapabilities: ['view', 'create', 'edit', 'suspend', 'investigate', 'export'],
    isReadOnly: false,
  },
  read_only_auditor: {
    id: 'read_only_auditor',
    label: 'Read-Only Auditor',
    description: 'Strict non-mutating inspection across audit trails, webhooks, ledger, and anonymized queues.',
    hierarchyRole: 'department_staff',
    departments: [...ALL_DEPARTMENTS],
    permissions: {
      vendor_marketplace: { view: true, manage: false, approve: false, viewSensitive: false },
      orders_operations: { view: true, manage: false, approve: false, viewSensitive: false },
      finance_payments: { view: true, manage: false, approve: false, viewSensitive: false },
      support_disputes: { view: true, manage: false, approve: false, viewSensitive: false },
      technical_platform: { view: true, manage: false, approve: false, viewSensitive: false },
    },
    allowedSections: [
      'overview',
      'customers',
      'vendors',
      'verifications',
      'catalogue',
      'editorial',
      'orders',
      'disputes',
      'finance',
      'promotions',
      'reviews',
      'activity',
      'investigations',
    ],
    granularCapabilities: ['view'],
    isReadOnly: true,
  },
  technical_platform: {
    id: 'technical_platform',
    label: 'Technical & Platform',
    description: 'System health, background job queues, webhooks, policies, delivery/warranty configs, and telemetry.',
    hierarchyRole: 'department_staff',
    departments: ['technical_platform'],
    permissions: {
      technical_platform: { view: true, manage: true, approve: true, viewSensitive: false },
    },
    allowedSections: ['overview', 'notifications', 'activity'],
    granularCapabilities: ['view', 'create', 'edit', 'approve', 'configure', 'export'],
    isReadOnly: false,
  },
};

export function inferRolePresetFromProfile(profile?: StaffProfileDto | null): AdminRolePresetId {
  if (!profile) return 'operations';
  if (profile.hierarchyRole === 'platform_owner' || profile.hierarchyRole === 'super_admin') {
    return 'super_admin';
  }
  if (profile.rolePreset && profile.rolePreset in ADMIN_ROLE_PRESETS) {
    if (profile.rolePreset === 'finance') {
      return profile.permissions?.finance_payments?.approve ? 'finance_checker' : 'finance_maker';
    }
    return profile.rolePreset;
  }
  const depts = profile.departments || [];
  if (depts.includes('finance_payments')) {
    return profile.permissions?.finance_payments?.approve ? 'finance_checker' : 'finance_maker';
  }
  if (depts.includes('technical_platform') && depts.length === 1) return 'technical_platform';
  if (depts.includes('vendor_marketplace') && depts.includes('orders_operations')) return 'operations';
  if (depts.includes('vendor_marketplace')) return 'vendor_verification';
  if (depts.includes('support_disputes')) return 'customer_support';
  if (depts.includes('orders_operations')) return 'operations';
  return 'operations';
}

export function getGranularCapabilitiesForProfile(
  profile?: StaffProfileDto | null
): GranularCapability[] {
  if (!profile || !profile.isActive) return [];
  if (isReadOnlyAuditor(profile)) return ['view'];
  if (profile.hierarchyRole === 'platform_owner' || profile.hierarchyRole === 'super_admin') {
    return [...ALL_GRANULAR_CAPABILITIES];
  }
  const preset = inferRolePresetFromProfile(profile);
  const caps = new Set<GranularCapability>(ADMIN_ROLE_PRESETS[preset]?.granularCapabilities || ['view']);
  const deptEntries = Object.values(profile.permissions || {});
  if (deptEntries.some((p) => p?.approve)) {
    caps.add('approve');
    caps.add('reject');
  } else if (preset !== 'finance_checker') {
    caps.delete('approve');
    caps.delete('reject');
    caps.delete('release');
  }
  return Array.from(caps);
}

export function hasGranularCapability(
  profile: StaffProfileDto | null | undefined,
  capability: GranularCapability
): boolean {
  return getGranularCapabilitiesForProfile(profile).includes(capability);
}

export function isReadOnlyAuditor(profile?: StaffProfileDto | null): boolean {
  if (!profile || !profile.isActive) return false;
  if (profile.hierarchyRole === 'platform_owner') return false;
  return profile.rolePreset === 'read_only_auditor';
}

export function isSuperAdminOrOwner(profile?: StaffProfileDto | null): boolean {
  if (!profile || !profile.isActive) return false;
  if (isReadOnlyAuditor(profile)) return false;
  return profile.hierarchyRole === 'platform_owner' || profile.hierarchyRole === 'super_admin';
}

export function hasStaffPermission(
  profile: StaffProfileDto | null | undefined,
  department: DepartmentScope,
  level: PermissionLevel
): boolean {
  if (!profile || !profile.isActive) return false;
  if (isReadOnlyAuditor(profile)) {
    // Read-only auditors can view dashboards/audit logs, NEVER manage, approve, or reveal raw PII
    if (level !== 'view') return false;
    const deptPerm = profile.permissions?.[department];
    return Boolean(deptPerm?.view ?? (profile.departments || []).includes(department));
  }
  if (profile.hierarchyRole === 'platform_owner' || profile.hierarchyRole === 'super_admin') {
    return true;
  }
  const deptPerm = profile.permissions?.[department];
  if (!deptPerm) return false;
  return Boolean(deptPerm[level]);
}

export function getAccessibleDepartments(
  profile: StaffProfileDto | null | undefined
): DepartmentScope[] {
  if (!profile || !profile.isActive) return [];
  if (isSuperAdminOrOwner(profile)) return [...ALL_DEPARTMENTS];
  return ALL_DEPARTMENTS.filter((dept) => hasStaffPermission(profile, dept, 'view'));
}

export function getAdminAllowedSections(
  profile: StaffProfileDto | null | undefined
): AdminSectionId[] {
  if (!profile || !profile.isActive) return [];
  if (profile.hierarchyRole === 'platform_owner' || profile.hierarchyRole === 'super_admin') {
    if (!isReadOnlyAuditor(profile)) return [...ALL_ADMIN_SECTIONS];
  }
  const preset = inferRolePresetFromProfile(profile);
  const presetSections = new Set<AdminSectionId>(ADMIN_ROLE_PRESETS[preset]?.allowedSections || ['overview']);
  if (hasStaffPermission(profile, 'vendor_marketplace', 'view')) {
    presetSections.add('vendors');
    presetSections.add('verifications');
    presetSections.add('catalogue');
  }
  if (hasStaffPermission(profile, 'orders_operations', 'view')) {
    presetSections.add('orders');
  }
  if (hasStaffPermission(profile, 'finance_payments', 'view')) {
    presetSections.add('finance');
  }
  if (hasStaffPermission(profile, 'support_disputes', 'view')) {
    presetSections.add('disputes');
    presetSections.add('investigations');
    presetSections.add('customers');
    presetSections.add('reviews');
  }
  if (hasStaffPermission(profile, 'technical_platform', 'view')) {
    presetSections.add('activity');
    presetSections.add('notifications');
    if (preset === 'legal_content_admin' || preset === 'read_only_auditor') {
      presetSections.add('legal_documents');
      presetSections.add('editorial');
    }
  }
  return ALL_ADMIN_SECTIONS.filter((sec) => presetSections.has(sec));
}

export function canViewMaskedNin(profile?: StaffProfileDto | null): boolean {
  if (!profile || !profile.isActive) return false;
  if (isSuperAdminOrOwner(profile)) return true;
  const preset = inferRolePresetFromProfile(profile);
  return (
    preset === 'identity_officer' ||
    preset === 'vendor_verification' ||
    preset === 'risk_fraud' ||
    preset === 'read_only_auditor'
  );
}

export function canRevealSensitiveNin(profile?: StaffProfileDto | null): boolean {
  if (!profile || !profile.isActive || isReadOnlyAuditor(profile)) return false;
  if (isSuperAdminOrOwner(profile)) return true;
  const preset = inferRolePresetFromProfile(profile);
  return (
    preset === 'identity_officer' &&
    Boolean(
      profile.permissions?.vendor_marketplace?.viewSensitive ||
        profile.permissions?.support_disputes?.viewSensitive
    )
  );
}

export function canPublishLegalDocuments(profile?: StaffProfileDto | null): boolean {
  if (!profile || !profile.isActive || isReadOnlyAuditor(profile)) return false;
  if (isSuperAdminOrOwner(profile)) return true;
  const preset = inferRolePresetFromProfile(profile);
  return (
    preset === 'legal_content_admin' &&
    hasStaffPermission(profile, 'technical_platform', 'approve')
  );
}

export function canApproveVendorApplications(profile?: StaffProfileDto | null): boolean {
  if (!profile || !profile.isActive || isReadOnlyAuditor(profile)) return false;
  if (isSuperAdminOrOwner(profile)) return true;
  const preset = inferRolePresetFromProfile(profile);
  return (
    preset === 'vendor_verification' &&
    hasStaffPermission(profile, 'vendor_marketplace', 'approve')
  );
}

export function hasAdminSectionAccess(
  profile: StaffProfileDto | null | undefined,
  section: AdminSectionId
): boolean {
  return getAdminAllowedSections(profile).includes(section);
}

export function requiresMakerChecker(params: {
  actionType: GovernanceActionType;
  amountNaira?: number;
  thresholds: MakerCheckerThresholds;
}): { required: boolean; triggerRule: string } {
  const { actionType, amountNaira = 0, thresholds } = params;

  switch (actionType) {
    case 'fee_config_change':
      return {
        required: thresholds.alwaysRequireFeeChanges,
        triggerRule: thresholds.alwaysRequireFeeChanges
          ? 'Platform fee rate updates always require second-approver sign-off.'
          : 'Direct execution allowed by threshold config.',
      };
    case 'vendor_bank_change':
      return {
        required: thresholds.alwaysRequireBankAccountChanges,
        triggerRule: thresholds.alwaysRequireBankAccountChanges
          ? 'Vendor payout bank changes require Maker-Checker approval.'
          : 'Direct execution allowed.',
      };
    case 'staff_permission_change':
    case 'threshold_change':
      return {
        required: thresholds.alwaysRequireRoleElevations,
        triggerRule: thresholds.alwaysRequireRoleElevations
          ? 'Staff permission elevations and threshold changes require Maker-Checker review.'
          : 'Direct execution allowed.',
      };
    case 'vendor_suspend':
      return {
        required: thresholds.alwaysRequireHighRiskVendorActions,
        triggerRule: thresholds.alwaysRequireHighRiskVendorActions
          ? 'High-risk vendor suspension requires Maker-Checker approval.'
          : 'Direct execution allowed.',
      };
    case 'settlement_release': {
      const over = amountNaira >= thresholds.settlementReleaseNaira;
      const required = thresholds.alwaysRequireForSettlement || over;
      return {
        required,
        triggerRule: thresholds.alwaysRequireForSettlement
          ? 'Settlement payouts always require dual-control Maker-Checker approval.'
          : over
          ? `Settlement amount ₦${amountNaira.toLocaleString()} meets/exceeds ₦${thresholds.settlementReleaseNaira.toLocaleString()} threshold.`
          : `Settlement amount ₦${amountNaira.toLocaleString()} is below ₦${thresholds.settlementReleaseNaira.toLocaleString()} threshold.`,
      };
    }
    case 'refund_issue':
    case 'dispute_resolve': {
      const over = amountNaira >= thresholds.refundNaira;
      return {
        required: over,
        triggerRule: over
          ? `Refund/Dispute financial impact ₦${amountNaira.toLocaleString()} meets/exceeds ₦${thresholds.refundNaira.toLocaleString()} threshold.`
          : `Refund/Dispute amount ₦${amountNaira.toLocaleString()} is below ₦${thresholds.refundNaira.toLocaleString()} threshold.`,
      };
    }
    case 'manual_financial_adjustment': {
      const over = Math.abs(amountNaira) >= thresholds.manualAdjustmentNaira;
      return {
        required: over,
        triggerRule: `Manual financial adjustment (₦${Math.abs(amountNaira).toLocaleString()}) requires dual-control sign-off.`,
      };
    }
    case 'sensitive_pii_reveal':
      return {
        required: thresholds.alwaysRequirePiiSensitiveReveal,
        triggerRule: thresholds.alwaysRequirePiiSensitiveReveal
          ? 'Sensitive KYC reveal requires Maker-Checker approval.'
          : 'Logged audit reveal authorized for staff with viewSensitive capability.',
      };
    default:
      return {
        required: false,
        triggerRule: 'Standard operational action executes with immutable audit logging.',
      };
  }
}

export function canCheckerDecideApproval(params: {
  approval: MakerCheckerApprovalItem;
  checkerUid: string;
  checkerProfile: StaffProfileDto | null | undefined;
}): { allowed: boolean; reason?: string } {
  const { approval, checkerUid, checkerProfile } = params;
  if (!checkerProfile || !checkerProfile.isActive) {
    return { allowed: false, reason: 'Active staff profile is required to review approvals.' };
  }
  if (approval.status !== 'pending') {
    return {
      allowed: false,
      reason: `Approval item is already ${approval.status} and cannot be decided again.`,
    };
  }
  if (approval.makerUid === checkerUid) {
    return {
      allowed: false,
      reason: 'Self-approval is strictly blocked: the Maker who submitted this action cannot approve or reject it.',
    };
  }
  const hasApprove = hasStaffPermission(checkerProfile, approval.department, 'approve');
  if (!hasApprove) {
    return {
      allowed: false,
      reason: `Insufficient permission: 'approve' capability in ${DEPARTMENT_LABELS[approval.department].label} or Super Admin role is required.`,
    };
  }
  if (
    (approval.actionType === 'staff_permission_change' || approval.actionType === 'threshold_change') &&
    !isSuperAdminOrOwner(checkerProfile)
  ) {
    return {
      allowed: false,
      reason: 'Only a Super Admin or Platform Owner may approve governance threshold or staff permission changes.',
    };
  }
  return { allowed: true };
}

export function maskSecretTail(value: string | undefined | null, visibleDigits = 4): string {
  const str = String(value || '').trim();
  if (!str) return 'Not provided';
  if (str.length <= visibleDigits) return '*'.repeat(str.length);
  return `${'*'.repeat(Math.max(4, str.length - visibleDigits))}${str.slice(-visibleDigits)}`;
}

export function maskEmailAddress(email: string | undefined | null): string {
  const str = String(email || '').trim();
  const at = str.indexOf('@');
  if (at <= 1) return str ? '***' : '';
  const local = str.slice(0, at);
  const domain = str.slice(at);
  return `${local[0]}${'*'.repeat(Math.min(5, local.length - 1))}${local.slice(-1)}${domain}`;
}

export function maskPhoneNumber(phone: string | undefined | null): string {
  const str = String(phone || '').trim();
  if (!str) return '';
  if (str.length <= 4) return '****';
  return `${str.slice(0, 4)}****${str.slice(-4)}`;
}

export function sanitizeVendorSensitiveFields<T extends Record<string, any>>(
  vendor: T,
  includeSensitive = false
): T {
  const payoutBankAccount = vendor.payoutBankAccount
    ? {
        ...vendor.payoutBankAccount,
        accountNumber: includeSensitive
          ? vendor.payoutBankAccount.accountNumber
          : maskSecretTail(vendor.payoutBankAccount.accountNumber, 4),
        isMasked: !includeSensitive,
      }
    : undefined;

  const kycDocuments = vendor.kycDocuments
    ? includeSensitive
      ? vendor.kycDocuments
      : {
          idType: vendor.kycDocuments.idType || 'Government ID',
          idNumberMasked: maskSecretTail(String(vendor.kycDocuments.idNumber || '0000'), 4),
          cacNumberMasked: vendor.cacNumber ? maskSecretTail(String(vendor.cacNumber), 4) : undefined,
          documentRefCount: Array.isArray(vendor.kycDocuments.files)
            ? vendor.kycDocuments.files.length
            : 1,
          isMasked: true,
        }
    : undefined;

  const safeSocialLinks = includeSensitive ? vendor.socialLinks : undefined;

  return {
    ...vendor,
    socialLinks: safeSocialLinks,
    payoutBankAccount,
    kycDocuments,
  };
}

export function sanitizeListingForPublic<T extends Record<string, any>>(
  listing: T,
  includeSensitive = false
): T {
  const { usedRightInspected: _dropInspected, ...rest } = listing;
  return {
    ...rest,
    imeiOrSerial: includeSensitive
      ? rest.imeiOrSerial
      : maskSecretTail(String(rest.imeiOrSerial || ''), 4),
  } as unknown as T;
}

export function sanitizeCustomerForAdmin<T extends Record<string, any>>(
  userRow: T,
  includeSensitive = false,
  options?: { includeContactDetails?: boolean; includeNinSummary?: boolean }
) {
  const {
    passwordHash: _dropPw,
    ninHash: _dropNinHash,
    ninEncrypted: _dropNinEncrypted,
    contactOtpHash: _dropOtpHash,
    ...rest
  } = userRow;

  const allowContact = options?.includeContactDetails ?? includeSensitive;
  const allowNinSummary = options?.includeNinSummary ?? includeSensitive;

  return {
    uid: String(rest.uid || ''),
    email: allowContact ? String(rest.email || '') : maskEmailAddress(rest.email),
    name: String(rest.name || ''),
    phone: allowContact ? String(rest.phone || '') : maskPhoneNumber(rest.phone),
    state: String(rest.state || 'Lagos State'),
    role: String(rest.role || 'buyer'),
    isSuspended: Boolean(rest.isSuspended),
    isDemo: Boolean(rest.isDemo),
    emailVerified: Boolean(rest.emailVerified),
    phoneVerified: Boolean(rest.phoneVerified),
    primaryContactChannel: String(rest.primaryContactChannel || 'email'),
    restrictionStatus: String(rest.restrictionStatus || (rest.isSuspended ? 'suspended' : 'active')),
    restrictionReason: rest.restrictionReason || null,
    restrictedByUid: rest.restrictedByUid || null,
    restrictedAt: rest.restrictedAt ? new Date(rest.restrictedAt).toISOString() : null,
    // Privacy rule: ONLY birthDay and birthMonth; birthYear is never collected or returned
    birthDay: rest.birthDay ?? null,
    birthMonth: rest.birthMonth ?? null,
    birthdayOptIn: Boolean(rest.birthdayOptIn),
    marketingOptIn: Boolean(rest.marketingOptIn),
    lastBirthdayNotifiedYear: rest.lastBirthdayNotifiedYear ?? null,
    ...(allowNinSummary
      ? {
          ninStatus: String(
            rest.ninStatus && rest.ninStatus !== 'unverified' ? rest.ninStatus : 'not_started'
          ),
          ninLast4: rest.ninLast4
            ? includeSensitive
              ? String(rest.ninLast4)
              : `*******${String(rest.ninLast4)}`
            : null,
          ninVerifiedName: includeSensitive ? rest.ninVerifiedName || null : null,
          ninConsentRecordedAt: rest.ninConsentRecordedAt
            ? new Date(rest.ninConsentRecordedAt).toISOString()
            : null,
          ninVerifiedAt: rest.ninVerifiedAt ? new Date(rest.ninVerifiedAt).toISOString() : null,
        }
      : {}),
    livenessStatus: String(rest.livenessStatus || 'not_started'),
    livenessAvatarConsent: Boolean(rest.livenessAvatarConsent),
    livenessVerifiedAt: rest.livenessVerifiedAt ? new Date(rest.livenessVerifiedAt).toISOString() : null,
    faceMatchStatus: String(rest.faceMatchStatus || 'not_performed'),
    profileAvatarFileId: rest.profileAvatarFileId || null,
    lastLoginAt: rest.lastLoginAt ? new Date(rest.lastLoginAt).toISOString() : null,
    createdAt: rest.createdAt ? new Date(rest.createdAt).toISOString() : new Date().toISOString(),
  };
}

export function formatHonestPaymentHoldLabel(status: string): string {
  switch (status) {
    case 'Payment Received':
    case 'Preparing Order':
    case 'Dispatched':
    case 'Delivered':
    case 'Inspection Period Active':
      return 'Held via Platform / Bachs Payment Processing';
    case 'Dispute Opened':
      return 'Frozen During Dispute Review';
    case 'Payment Approved for Release':
      return 'Cleared for Vendor Settlement';
    case 'Settled':
      return 'Settled to Vendor';
    case 'Refunded':
      return 'Refunded to Customer';
    default:
      return status;
  }
}
