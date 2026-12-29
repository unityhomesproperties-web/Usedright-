import React from 'react';
import { Plus, Trash2, AlertTriangle, Info } from 'lucide-react';
import {
  getCategoryAttributeSchema,
  type ConsoleGameEntry,
  type GameDeliveryFormat,
  type PartOriginStatus,
  type ReplacedComponentEntry,
} from '../../utils/categorySchemas';

interface CategoryAttributeFieldsProps {
  category: string;
  values: Record<string, unknown>;
  onChange: (next: Record<string, unknown>) => void;
  validationErrors?: string[];
  validationWarnings?: string[];
}

const GAME_FORMAT_OPTIONS: Array<{ value: GameDeliveryFormat; label: string }> = [
  { value: 'physical_disc', label: 'Physical Disc (included in box)' },
  { value: 'digital_code_unused', label: 'Unused Digital Code' },
  { value: 'transferable_license', label: 'Transferable License' },
  { value: 'installed_on_console', label: 'Installed on Console (non-guaranteed)' },
  { value: 'vendor_account_tied', label: 'Vendor Account-Tied (warning shown)' },
];

const PART_STATUS_OPTIONS: Array<{ value: PartOriginStatus; label: string }> = [
  { value: 'genuine_original', label: 'Genuine / New Original' },
  { value: 'genuine_used', label: 'Used Genuine (pulled from another unit)' },
  { value: 'third_party', label: 'Third-Party / Aftermarket' },
  { value: 'repaired', label: 'Repaired Component' },
  { value: 'unknown', label: 'Unknown Origin' },
];

export const CategoryAttributeFields: React.FC<CategoryAttributeFieldsProps> = ({
  category,
  values,
  onChange,
  validationErrors = [],
  validationWarnings = [],
}) => {
  const schema = getCategoryAttributeSchema(category);
  if (schema.length === 0) return null;

  const grouped = schema.reduce<Record<string, typeof schema>>((acc, field) => {
    const grp = field.groupName || 'Specifications';
    if (!acc[grp]) acc[grp] = [];
    acc[grp].push(field);
    return acc;
  }, {});

  const updateKey = (key: string, val: unknown) => {
    onChange({ ...values, [key]: val });
  };

  return (
    <div className="space-y-5">
      {validationErrors.length > 0 && (
        <div className="rounded-xl border border-[#D9534F]/40 bg-[#D9534F]/5 p-3.5 text-sm text-[#24212B]">
          <div className="flex items-center gap-2 font-semibold text-[#D9534F] mb-1">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Fix these category disclosures before saving</span>
          </div>
          <ul className="list-disc pl-5 space-y-1 text-xs text-[#24212B]/90">
            {validationErrors.map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      {validationWarnings.length > 0 && (
        <div className="rounded-xl border border-[#A981FF]/40 bg-[#F5F0FF] p-3.5 text-xs text-[#24212B] space-y-1">
          <div className="flex items-center gap-1.5 font-semibold text-[#5E3AB8]">
            <Info className="w-3.5 h-3.5 shrink-0" />
            <span>Transparency Notice</span>
          </div>
          {validationWarnings.map((w, i) => (
            <p key={i}>{w}</p>
          ))}
        </div>
      )}

      {Object.entries(grouped).map(([groupName, fields]) => (
        <div
          key={groupName}
          className="rounded-xl border border-[#EAE6F0] bg-white p-4 space-y-4"
        >
          <h4 className="text-sm font-semibold text-[#24212B] border-b border-[#EAE6F0] pb-2">
            {groupName}
          </h4>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {fields.map((field) => {
              const rawVal = values[field.key];
              if (field.fieldType === 'games_list') {
                const list = Array.isArray(rawVal) ? (rawVal as ConsoleGameEntry[]) : [];
                return (
                  <div key={field.key} className="md:col-span-2 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <label className="text-xs font-semibold text-[#24212B] block">
                          {field.label}
                        </label>
                        {field.helpText && (
                          <p className="text-[11px] text-[#716B7B] mt-0.5">{field.helpText}</p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          updateKey(field.key, [
                            ...list,
                            {
                              title: '',
                              format:
                                field.key === 'gamesIncluded'
                                  ? 'physical_disc'
                                  : 'installed_on_console',
                              transferable: field.key === 'gamesIncluded',
                              accountRequired: field.key !== 'gamesIncluded',
                            } as ConsoleGameEntry,
                          ])
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-[#A981FF] px-2.5 py-1.5 text-xs font-semibold text-[#5E3AB8] hover:bg-[#F5F0FF] transition-colors shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" /> Add Game
                      </button>
                    </div>
                    {list.length === 0 ? (
                      <p className="text-xs text-[#716B7B] italic">No games added yet.</p>
                    ) : (
                      <div className="space-y-2">
                        {list.map((g, idx) => (
                          <div
                            key={idx}
                            className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center rounded-lg border border-[#EAE6F0] bg-[#FAF8F4] p-2.5"
                          >
                            <input
                              type="text"
                              value={g.title || ''}
                              onChange={(e) => {
                                const next = [...list];
                                next[idx] = { ...g, title: e.target.value };
                                updateKey(field.key, next);
                              }}
                              placeholder="Game title (e.g. FC 25, God of War)"
                              className="sm:col-span-4 rounded-lg border border-[#EAE6F0] bg-white px-2.5 py-1.5 text-xs text-[#24212B]"
                            />
                            <select
                              value={g.format}
                              onChange={(e) => {
                                const fmt = e.target.value as GameDeliveryFormat;
                                const next = [...list];
                                next[idx] = {
                                  ...g,
                                  format: fmt,
                                  transferable: fmt === 'vendor_account_tied' ? false : g.transferable,
                                  accountRequired: fmt === 'vendor_account_tied' || fmt === 'installed_on_console',
                                };
                                updateKey(field.key, next);
                              }}
                              className="sm:col-span-5 rounded-lg border border-[#EAE6F0] bg-white px-2 py-1.5 text-xs text-[#24212B]"
                            >
                              {GAME_FORMAT_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                            <label className="sm:col-span-2 flex items-center gap-1.5 text-[11px] text-[#24212B]">
                              <input
                                type="checkbox"
                                checked={Boolean(g.transferable)}
                                disabled={g.format === 'vendor_account_tied'}
                                onChange={(e) => {
                                  const next = [...list];
                                  next[idx] = { ...g, transferable: e.target.checked };
                                  updateKey(field.key, next);
                                }}
                                className="rounded border-[#EAE6F0]"
                              />
                              Transferable
                            </label>
                            <button
                              type="button"
                              aria-label="Remove game"
                              onClick={() => updateKey(field.key, list.filter((_, i) => i !== idx))}
                              className="sm:col-span-1 inline-flex items-center justify-center p-1.5 text-[#716B7B] hover:text-[#D9534F]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              }

              if (field.fieldType === 'parts_list') {
                const list = Array.isArray(rawVal) ? (rawVal as ReplacedComponentEntry[]) : [];
                return (
                  <div key={field.key} className="md:col-span-2 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <label className="text-xs font-semibold text-[#24212B] block">
                          {field.label}
                        </label>
                        {field.helpText && (
                          <p className="text-[11px] text-[#716B7B] mt-0.5">{field.helpText}</p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          updateKey(field.key, [
                            ...list,
                            { component: 'Battery', partStatus: 'unknown', notes: '' },
                          ])
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-[#A981FF] px-2.5 py-1.5 text-xs font-semibold text-[#5E3AB8] hover:bg-[#F5F0FF] transition-colors shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" /> Add Part
                      </button>
                    </div>
                    {list.map((p, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center rounded-lg border border-[#EAE6F0] bg-[#FAF8F4] p-2.5"
                      >
                        <input
                          type="text"
                          value={p.component || ''}
                          onChange={(e) => {
                            const next = [...list];
                            next[idx] = { ...p, component: e.target.value };
                            updateKey(field.key, next);
                          }}
                          placeholder="Part (Screen, Battery, Camera)"
                          className="sm:col-span-4 rounded-lg border border-[#EAE6F0] bg-white px-2.5 py-1.5 text-xs text-[#24212B]"
                        />
                        <select
                          value={p.partStatus}
                          onChange={(e) => {
                            const next = [...list];
                            next[idx] = { ...p, partStatus: e.target.value as PartOriginStatus };
                            updateKey(field.key, next);
                          }}
                          className="sm:col-span-4 rounded-lg border border-[#EAE6F0] bg-white px-2 py-1.5 text-xs text-[#24212B]"
                        >
                          {PART_STATUS_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={p.notes || ''}
                          onChange={(e) => {
                            const next = [...list];
                            next[idx] = { ...p, notes: e.target.value };
                            updateKey(field.key, next);
                          }}
                          placeholder="Notes (optional)"
                          className="sm:col-span-3 rounded-lg border border-[#EAE6F0] bg-white px-2.5 py-1.5 text-xs text-[#24212B]"
                        />
                        <button
                          type="button"
                          aria-label="Remove replaced part"
                          onClick={() => updateKey(field.key, list.filter((_, i) => i !== idx))}
                          className="sm:col-span-1 inline-flex items-center justify-center p-1.5 text-[#716B7B] hover:text-[#D9534F]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                );
              }

              if (field.fieldType === 'boolean') {
                return (
                  <label
                    key={field.key}
                    className="flex items-start gap-2.5 rounded-lg border border-[#EAE6F0] bg-[#FAF8F4] p-3 text-xs text-[#24212B] cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(rawVal)}
                      onChange={(e) => updateKey(field.key, e.target.checked)}
                      className="mt-0.5 rounded border-[#EAE6F0]"
                    />
                    <span>
                      <span className="font-semibold block">{field.label}</span>
                      {field.helpText && (
                        <span className="text-[11px] text-[#716B7B]">{field.helpText}</span>
                      )}
                    </span>
                  </label>
                );
              }

              if (field.fieldType === 'textarea') {
                return (
                  <div key={field.key} className="md:col-span-2">
                    <label className="text-xs font-semibold text-[#24212B] block mb-1">
                      {field.label}
                      {field.required && <span className="text-[#D9534F] ml-0.5">*</span>}
                    </label>
                    <textarea
                      rows={3}
                      value={String(rawVal || '')}
                      onChange={(e) => updateKey(field.key, e.target.value)}
                      placeholder={field.placeholder}
                      className="w-full rounded-lg border border-[#EAE6F0] bg-white px-3 py-2 text-xs text-[#24212B] focus:border-[#A981FF] focus:outline-none"
                    />
                    {field.helpText && (
                      <p className="text-[11px] text-[#716B7B] mt-1">{field.helpText}</p>
                    )}
                  </div>
                );
              }

              if (field.fieldType === 'select') {
                return (
                  <div key={field.key}>
                    <label className="text-xs font-semibold text-[#24212B] block mb-1">
                      {field.label}
                      {field.required && <span className="text-[#D9534F] ml-0.5">*</span>}
                    </label>
                    <select
                      value={String(rawVal || '')}
                      onChange={(e) => updateKey(field.key, e.target.value)}
                      className="w-full rounded-lg border border-[#EAE6F0] bg-white px-3 py-2 text-xs text-[#24212B] focus:border-[#A981FF] focus:outline-none"
                    >
                      <option value="">Select {field.label}...</option>
                      {(field.options || []).map((opt) => (
                        <option key={opt} value={opt}>
                          {opt.replace(/_/g, ' ')}
                        </option>
                      ))}
                    </select>
                    {field.helpText && (
                      <p className="text-[11px] text-[#716B7B] mt-1">{field.helpText}</p>
                    )}
                  </div>
                );
              }

              return (
                <div key={field.key}>
                  <label className="text-xs font-semibold text-[#24212B] block mb-1">
                    {field.label}
                    {field.required && <span className="text-[#D9534F] ml-0.5">*</span>}
                  </label>
                  <input
                    type={field.fieldType === 'number' ? 'number' : 'text'}
                    value={rawVal === null || rawVal === undefined ? '' : String(rawVal)}
                    onChange={(e) =>
                      updateKey(
                        field.key,
                        field.fieldType === 'number'
                          ? e.target.value === ''
                            ? null
                            : Number(e.target.value)
                          : e.target.value
                      )
                    }
                    placeholder={field.placeholder}
                    className="w-full rounded-lg border border-[#EAE6F0] bg-white px-3 py-2 text-xs text-[#24212B] focus:border-[#A981FF] focus:outline-none"
                  />
                  {field.helpText && (
                    <p className="text-[11px] text-[#716B7B] mt-1">{field.helpText}</p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
};
