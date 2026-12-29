import React, { useCallback, useEffect, useState } from 'react';
import {
  ALL_DEPARTMENTS,
  ADMIN_ROLE_PRESETS,
  AdminRolePresetId,
  CANONICAL_NINE_ROLE_IDS,
  DEPARTMENT_LABELS,
  DepartmentPermissions,
  DepartmentScope,
  getGranularCapabilitiesForProfile,
  GRANULAR_CAPABILITY_LABELS,
  MakerCheckerThresholds,
  StaffPermissionsMap,
  StaffProfileDto,
} from '../../server/governance';
import {
  KeyRound,
  Lock,
  Plus,
  ShieldCheck,
  Sliders,
  UserCheck,
  UserX,
} from 'lucide-react';
import { PasswordInput } from '../common/PasswordInput';

interface StaffMatrixWorkspaceProps {
  staffProfiles: StaffProfileDto[];
  thresholds: MakerCheckerThresholds;
  isReadOnly?: boolean;
  onCreateStaff: (payload: {
    email: string;
    fullName: string;
    password?: string;
    hierarchyRole: 'super_admin' | 'department_staff';
    rolePreset?: AdminRolePresetId;
    departments: DepartmentScope[];
    permissions: StaffPermissionsMap;
  }) => Promise<void>;
  onUpdateStaffRole?: (
    uid: string,
    payload: {
      hierarchyRole: 'super_admin' | 'department_staff';
      rolePreset: AdminRolePresetId;
      departments: DepartmentScope[];
      permissions: StaffPermissionsMap;
      reason: string;
    }
  ) => Promise<void>;
  onToggleStaffActive: (uid: string, nextActive: boolean) => Promise<void>;
  onRevokeSessions: (uid: string) => Promise<void>;
  onSaveThresholds: (next: Partial<MakerCheckerThresholds> & { reason: string }) => Promise<void>;
}

const DEFAULT_PERM: DepartmentPermissions = {
  view: false,
  manage: false,
  approve: false,
  viewSensitive: false,
};

const ROLE_PRESET_IDS: AdminRolePresetId[] = CANONICAL_NINE_ROLE_IDS;

function buildMatrixFromPreset(presetId: AdminRolePresetId): Record<DepartmentScope, DepartmentPermissions> {
  const preset = ADMIN_ROLE_PRESETS[presetId];
  return {
    vendor_marketplace: { ...(preset.permissions.vendor_marketplace || DEFAULT_PERM) },
    orders_operations: { ...(preset.permissions.orders_operations || DEFAULT_PERM) },
    finance_payments: { ...(preset.permissions.finance_payments || DEFAULT_PERM) },
    support_disputes: { ...(preset.permissions.support_disputes || DEFAULT_PERM) },
    technical_platform: { ...(preset.permissions.technical_platform || DEFAULT_PERM) },
  };
}

export const StaffMatrixWorkspace: React.FC<StaffMatrixWorkspaceProps> = ({
  staffProfiles,
  thresholds,
  isReadOnly = false,
  onCreateStaff,
  onUpdateStaffRole,
  onToggleStaffActive,
  onRevokeSessions,
  onSaveThresholds,
}) => {
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRolePreset, setNewRolePreset] = useState<AdminRolePresetId>('customer_support');
  const [newHierarchy, setNewHierarchy] = useState<'super_admin' | 'department_staff'>(
    'department_staff'
  );
  const [permMatrix, setPermMatrix] = useState<Record<DepartmentScope, DepartmentPermissions>>(() =>
    buildMatrixFromPreset('customer_support')
  );
  const [feedback, setFeedback] = useState<string | null>(null);

  const [roleDrafts, setRoleDrafts] = useState<Record<string, AdminRolePresetId>>({});
  const [roleReasonDraft, setRoleReasonDraft] = useState('Role preset assignment review');

  const [settlementThreshold, setSettlementThreshold] = useState(thresholds.settlementReleaseNaira);
  const [refundThreshold, setRefundThreshold] = useState(thresholds.refundNaira);
  const [alwaysSettlement, setAlwaysSettlement] = useState(thresholds.alwaysRequireForSettlement);
  const [alwaysFees, setAlwaysFees] = useState(thresholds.alwaysRequireFeeChanges);
  const [alwaysBank, setAlwaysBank] = useState(thresholds.alwaysRequireBankAccountChanges);
  const [alwaysVendorSuspend, setAlwaysVendorSuspend] = useState(
    thresholds.alwaysRequireHighRiskVendorActions
  );
  const [thresholdReason, setThresholdReason] = useState(
    'Quarterly dual-control governance threshold calibration'
  );

  useEffect(() => {
    setSettlementThreshold(thresholds.settlementReleaseNaira);
    setRefundThreshold(thresholds.refundNaira);
    setAlwaysSettlement(thresholds.alwaysRequireForSettlement);
    setAlwaysFees(thresholds.alwaysRequireFeeChanges);
    setAlwaysBank(thresholds.alwaysRequireBankAccountChanges);
    setAlwaysVendorSuspend(thresholds.alwaysRequireHighRiskVendorActions);
  }, [thresholds]);

  const applyPresetToForm = useCallback((presetId: AdminRolePresetId) => {
    const preset = ADMIN_ROLE_PRESETS[presetId];
    setNewRolePreset(presetId);
    setNewHierarchy(preset.hierarchyRole === 'super_admin' ? 'super_admin' : 'department_staff');
    setPermMatrix(buildMatrixFromPreset(presetId));
  }, []);

  const toggleCapability = (dept: DepartmentScope, cap: keyof DepartmentPermissions) => {
    if (newRolePreset === 'read_only_auditor' && cap !== 'view') return;
    setPermMatrix((prev) => {
      const current = prev[dept];
      const nextVal = !current[cap];
      const nextDept: DepartmentPermissions = {
        ...current,
        [cap]: nextVal,
        view: nextVal ? true : current.view,
      };
      return { ...prev, [dept]: nextDept };
    });
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) return;
    setFeedback(null);
    const activeDepts =
      newHierarchy === 'super_admin'
        ? [...ALL_DEPARTMENTS]
        : ALL_DEPARTMENTS.filter((d) => permMatrix[d].view);

    await onCreateStaff({
      email: newEmail.trim(),
      fullName: newName.trim(),
      password: newPassword.trim() || undefined,
      hierarchyRole: newHierarchy,
      rolePreset: newRolePreset,
      departments: activeDepts,
      permissions: permMatrix,
    });
    setNewEmail('');
    setNewName('');
    setNewPassword('');
    setShowCreateForm(false);
    setFeedback('Staff account provisioned and logged in audit trail.');
  };

  const handleApplyRoleChange = async (sp: StaffProfileDto) => {
    if (isReadOnly || !onUpdateStaffRole) return;
    const targetPreset = roleDrafts[sp.userUid] || sp.rolePreset || 'operations';
    const presetDef = ADMIN_ROLE_PRESETS[targetPreset];
    await onUpdateStaffRole(sp.userUid, {
      hierarchyRole: presetDef.hierarchyRole === 'super_admin' ? 'super_admin' : 'department_staff',
      rolePreset: targetPreset,
      departments: [...presetDef.departments],
      permissions: buildMatrixFromPreset(targetPreset),
      reason: roleReasonDraft.trim() || 'Authorized staff role preset update',
    });
    setFeedback(`Role update submitted for ${sp.fullName} (${presetDef.label}).`);
  };

  const handleThresholdSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) return;
    await onSaveThresholds({
      settlementReleaseNaira: Number(settlementThreshold),
      refundNaira: Number(refundThreshold),
      alwaysRequireForSettlement: alwaysSettlement,
      alwaysRequireFeeChanges: alwaysFees,
      alwaysRequireBankAccountChanges: alwaysBank,
      alwaysRequireHighRiskVendorActions: alwaysVendorSuspend,
      reason: thresholdReason,
    });
    setFeedback('Maker-Checker governance thresholds updated.');
  };

  return (
    <div className="space-y-6">
      {feedback && (
        <div className="p-3 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-xs font-medium text-[#211B2B]">
          {feedback}
        </div>
      )}

      <section className="bg-white rounded-xl border border-[#EAE6F0] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#EAE6F0] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#A981FF]" />
              Staff Accounts &amp; 9-Role RBAC Matrix
            </h2>
            <p className="text-xs text-[#716B7B] mt-0.5">
              Assign canonical 9-role presets (Super Admin, Vendor Verification, Operations, Finance Maker, Finance Checker, Customer Support, Risk &amp; Fraud, Read-Only Auditor, Technical &amp; Platform) with 11 granular capabilities.
            </p>
          </div>
          {!isReadOnly && (
            <button
              type="button"
              onClick={() => setShowCreateForm((v) => !v)}
              className="px-3.5 py-2 rounded-lg bg-[#A981FF] hover:bg-[#B796FE] text-white text-xs font-medium flex items-center gap-1.5 min-h-[38px] whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              {showCreateForm ? 'Close Form' : 'Provision Staff Member'}
            </button>
          )}
        </div>

        {showCreateForm && !isReadOnly && (
          <form onSubmit={handleCreateSubmit} className="p-5 bg-[#FAF9FC] border-b border-[#EAE6F0] space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block font-medium text-[#211B2B] mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Folake Adebayo"
                  className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white focus:outline-none focus:border-[#A981FF]"
                />
              </div>
              <div>
                <label className="block font-medium text-[#211B2B] mb-1">Staff Email</label>
                <input
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="folake@example.com"
                  className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white focus:outline-none focus:border-[#A981FF]"
                />
              </div>
              <div>
                <label htmlFor="staff-initial-password" className="block font-medium text-[#211B2B] mb-1">
                  Initial Password
                </label>
                <PasswordInput
                  id="staff-initial-password"
                  toggleTestId="toggle-staff-password"
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min 8 characters"
                  autoComplete="new-password"
                  className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white text-[#24212B] focus:outline-none focus:border-[#A981FF] focus:ring-2 focus:ring-[#D0BCFC]/60"
                />
              </div>
              <div>
                <label className="block font-medium text-[#211B2B] mb-1">Admin Role Preset</label>
                <select
                  value={newRolePreset}
                  onChange={(e) => applyPresetToForm(e.target.value as AdminRolePresetId)}
                  className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white focus:outline-none focus:border-[#A981FF]"
                >
                  {ROLE_PRESET_IDS.map((pid) => (
                    <option key={pid} value={pid}>
                      {ADMIN_ROLE_PRESETS[pid].label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="p-3 rounded-lg bg-white border border-[#EAE6F0] text-xs text-[#4A4356]">
              <strong className="text-[#211B2B]">{ADMIN_ROLE_PRESETS[newRolePreset].label}:</strong>{' '}
              {ADMIN_ROLE_PRESETS[newRolePreset].description}
            </div>

            {newHierarchy === 'department_staff' && (
              <div className="overflow-x-auto border border-[#EAE6F0] rounded-lg bg-white">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#FAF9FC] border-b border-[#EAE6F0] text-[#716B7B]">
                    <tr>
                      <th className="py-2.5 px-3 font-medium">Department Scope</th>
                      <th className="py-2.5 px-3 font-medium text-center">View</th>
                      <th className="py-2.5 px-3 font-medium text-center">Manage (Maker)</th>
                      <th className="py-2.5 px-3 font-medium text-center">Approve (Checker)</th>
                      <th className="py-2.5 px-3 font-medium text-center">View Sensitive KYC</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE6F0]">
                    {ALL_DEPARTMENTS.map((dept) => (
                      <tr key={dept}>
                        <td className="py-2.5 px-3 font-medium text-[#211B2B]">
                          {DEPARTMENT_LABELS[dept].label}
                        </td>
                        {(['view', 'manage', 'approve', 'viewSensitive'] as const).map((cap) => (
                          <td key={cap} className="py-2.5 px-3 text-center">
                            <input
                              type="checkbox"
                              disabled={newRolePreset === 'read_only_auditor' && cap !== 'view'}
                              aria-label={`${DEPARTMENT_LABELS[dept].label} ${cap}`}
                              checked={permMatrix[dept][cap]}
                              onChange={() => toggleCapability(dept, cap)}
                              className="accent-[#A981FF] w-4 h-4"
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white text-xs font-medium text-[#716B7B]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[#A981FF] hover:bg-[#B796FE] text-white text-xs font-semibold"
              >
                Save &amp; Provision Access
              </button>
            </div>
          </form>
        )}

        {onUpdateStaffRole && !isReadOnly && (
          <div className="px-5 py-2.5 bg-[#FAF9FC] border-b border-[#EAE6F0] flex flex-wrap items-center gap-2 text-xs">
            <span className="font-medium text-[#716B7B]">Audit Reason for Role Changes:</span>
            <input
              type="text"
              value={roleReasonDraft}
              onChange={(e) => setRoleReasonDraft(e.target.value)}
              className="flex-1 min-w-[220px] px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
            />
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#FAF9FC] border-b border-[#EAE6F0] text-[#716B7B]">
              <tr>
                <th className="py-3 px-4 font-medium">Staff Member</th>
                <th className="py-3 px-4 font-medium">Role Preset &amp; Hierarchy</th>
                <th className="py-3 px-4 font-medium">Assigned Departments &amp; Capabilities</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium text-right">Session &amp; Role Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAE6F0]">
              {staffProfiles.map((sp) => {
                const isOwner = sp.hierarchyRole === 'platform_owner';
                const activePreset = sp.rolePreset || 'operations';
                const draftPreset = roleDrafts[sp.userUid] || activePreset;
                return (
                  <tr key={sp.userUid} className="hover:bg-[#FAF9FC]">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#211B2B]">{sp.fullName}</div>
                      <div className="text-[11px] text-[#716B7B] font-mono">{sp.email}</div>
                    </td>
                    <td className="py-3 px-4 font-medium text-[#211B2B]">
                      <div>
                        {sp.hierarchyRole === 'platform_owner'
                          ? 'Platform Owner'
                          : ADMIN_ROLE_PRESETS[activePreset]?.label || activePreset}
                      </div>
                      <div className="text-[11px] text-[#716B7B] font-mono">{activePreset}</div>
                    </td>
                    <td className="py-3 px-4">
                      {(() => {
                        const resolvedCaps = getGranularCapabilitiesForProfile(sp);
                        const capLabels = GRANULAR_CAPABILITY_LABELS.filter((c) =>
                          resolvedCaps.includes(c.key)
                        );
                        return (
                          <div className="space-y-1.5">
                            {sp.hierarchyRole !== 'department_staff' ? (
                              <div className="text-[11px] font-medium text-[#4A4356]">
                                All 5 Departments · Executive Authority
                              </div>
                            ) : (
                              <div className="space-y-0.5">
                                {sp.departments.map((d) => {
                                  const p = sp.permissions[d];
                                  const caps = [
                                    p?.view && 'View',
                                    p?.manage && 'Manage',
                                    p?.approve && 'Approve',
                                    p?.viewSensitive && 'Sensitive',
                                  ]
                                    .filter(Boolean)
                                    .join(' · ');
                                  return (
                                    <div key={d} className="text-[11px] text-[#211B2B]">
                                      <span className="font-medium">
                                        {DEPARTMENT_LABELS[d]?.shortLabel || d}:
                                      </span>{' '}
                                      <span className="text-[#716B7B]">{caps || 'Read-only'}</span>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                            <div className="flex flex-wrap gap-1">
                              {capLabels.map((c) => (
                                <span
                                  key={c.key}
                                  className="px-1.5 py-0.5 rounded bg-[#F5F0FF] border border-[#D0BCFC]/70 text-[10px] font-medium text-[#30102F]"
                                >
                                  {c.label}
                                </span>
                              ))}
                            </div>
                          </div>
                        );
                      })()}
                    </td>
                    <td className="py-3 px-4">
                      <span className={`font-medium ${sp.isActive ? 'text-[#16A34A]' : 'text-[#DC2626]'}`}>
                        {sp.isActive ? 'Active' : 'Suspended'}
                      </span>
                      <span className="text-[#716B7B]"> · {sp.mfaRequired ? 'MFA Enforced' : 'Standard'}</span>
                    </td>
                    <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                      {!isOwner && !isReadOnly && (
                        <>
                          {onUpdateStaffRole && (
                            <span className="inline-flex items-center gap-1">
                              <select
                                aria-label={`Role preset for ${sp.fullName}`}
                                value={draftPreset}
                                onChange={(e) =>
                                  setRoleDrafts((prev) => ({
                                    ...prev,
                                    [sp.userUid]: e.target.value as AdminRolePresetId,
                                  }))
                                }
                                className="px-2 py-1 rounded-lg border border-[#EAE6F0] bg-white text-[11px]"
                              >
                                {ROLE_PRESET_IDS.map((pid) => (
                                  <option key={pid} value={pid}>
                                    {ADMIN_ROLE_PRESETS[pid].label}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() => void handleApplyRoleChange(sp)}
                                className="px-2 py-1 rounded-lg border border-[#D0BCFC] bg-[#F5F0FF] text-[11px] font-medium text-[#30102F]"
                              >
                                Apply
                              </button>
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => onRevokeSessions(sp.userUid)}
                            className="px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white hover:border-[#A981FF] text-[11px] font-medium text-[#211B2B] inline-flex items-center gap-1"
                          >
                            <KeyRound className="w-3 h-3 text-[#A981FF]" />
                            Revoke
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleStaffActive(sp.userUid, !sp.isActive)}
                            className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 ${
                              sp.isActive
                                ? 'border-[#FED7D7] bg-[#FFF5F5] text-[#C53030]'
                                : 'border-[#D0BCFC] bg-[#F5F0FF] text-[#7E4EF2]'
                            }`}
                          >
                            {sp.isActive ? (
                              <>
                                <UserX className="w-3 h-3" />
                                Suspend
                              </>
                            ) : (
                              <>
                                <UserCheck className="w-3 h-3" />
                                Reactivate
                              </>
                            )}
                          </button>
                        </>
                      )}
                      {isOwner && (
                        <span className="text-[11px] text-[#716B7B] inline-flex items-center gap-1">
                          <Lock className="w-3 h-3" /> Protected Root
                        </span>
                      )}
                      {!isOwner && isReadOnly && (
                        <span className="text-[11px] text-[#716B7B]">Read-Only</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="bg-white rounded-xl border border-[#EAE6F0] p-5">
        <div className="flex items-center justify-between gap-2 pb-4 border-b border-[#EAE6F0]">
          <div>
            <h3 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
              <Sliders className="w-4 h-4 text-[#A981FF]" />
              Maker-Checker Approval Thresholds
            </h3>
            <p className="text-xs text-[#716B7B] mt-0.5">
              Configure monetary Naira thresholds and mandatory dual-control policies for sensitive platform actions.
            </p>
          </div>
          <span className="text-[11px] text-[#716B7B]">
            Last updated by {thresholds.updatedBy}
          </span>
        </div>

        <form onSubmit={handleThresholdSave} className="pt-4 space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-medium text-[#211B2B] mb-1">
                Settlement Release Threshold (₦)
              </label>
              <input
                type="number"
                min={0}
                disabled={isReadOnly}
                value={settlementThreshold}
                onChange={(e) => setSettlementThreshold(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] font-mono tabular-nums focus:outline-none focus:border-[#A981FF]"
              />
            </div>
            <div>
              <label className="block font-medium text-[#211B2B] mb-1">
                Refund / Dispute Payout Threshold (₦)
              </label>
              <input
                type="number"
                min={0}
                disabled={isReadOnly}
                value={refundThreshold}
                onChange={(e) => setRefundThreshold(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] font-mono tabular-nums focus:outline-none focus:border-[#A981FF]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <label className="flex items-center gap-2.5 p-3 rounded-lg bg-[#FAF9FC] border border-[#EAE6F0] cursor-pointer">
              <input
                type="checkbox"
                disabled={isReadOnly}
                checked={alwaysSettlement}
                onChange={(e) => setAlwaysSettlement(e.target.checked)}
                className="accent-[#A981FF]"
              />
              <span>Always require Checker sign-off for Vendor Settlements</span>
            </label>
            <label className="flex items-center gap-2.5 p-3 rounded-lg bg-[#FAF9FC] border border-[#EAE6F0] cursor-pointer">
              <input
                type="checkbox"
                disabled={isReadOnly}
                checked={alwaysFees}
                onChange={(e) => setAlwaysFees(e.target.checked)}
                className="accent-[#A981FF]"
              />
              <span>Always require Checker sign-off for Platform Fee changes</span>
            </label>
            <label className="flex items-center gap-2.5 p-3 rounded-lg bg-[#FAF9FC] border border-[#EAE6F0] cursor-pointer">
              <input
                type="checkbox"
                disabled={isReadOnly}
                checked={alwaysBank}
                onChange={(e) => setAlwaysBank(e.target.checked)}
                className="accent-[#A981FF]"
              />
              <span>Always require Checker sign-off for Vendor Bank updates</span>
            </label>
            <label className="flex items-center gap-2.5 p-3 rounded-lg bg-[#FAF9FC] border border-[#EAE6F0] cursor-pointer">
              <input
                type="checkbox"
                disabled={isReadOnly}
                checked={alwaysVendorSuspend}
                onChange={(e) => setAlwaysVendorSuspend(e.target.checked)}
                className="accent-[#A981FF]"
              />
              <span>Always require Checker sign-off for Account Suspensions</span>
            </label>
          </div>

          {!isReadOnly && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <input
                type="text"
                value={thresholdReason}
                onChange={(e) => setThresholdReason(e.target.value)}
                placeholder="Audit reason for threshold adjustment..."
                className="flex-1 min-w-[240px] px-3 py-2 rounded-lg border border-[#EAE6F0] focus:outline-none focus:border-[#A981FF]"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold min-h-[38px] whitespace-nowrap shrink-0"
              >
                Save Governance Thresholds
              </button>
            </div>
          )}
        </form>
      </section>
    </div>
  );
};
