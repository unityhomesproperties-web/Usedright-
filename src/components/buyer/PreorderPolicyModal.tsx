import React, { useEffect, useState } from 'react';
import { X, FileCheck2, ShieldCheck } from 'lucide-react';
import { getAuthSessionToken } from '../../utils/apiClient';

interface PreorderPolicyModalProps {
  isOpen: boolean;
  policyType: 'customer' | 'vendor';
  onClose: () => void;
  onAccepted?: () => void;
}

export const PreorderPolicyModal: React.FC<PreorderPolicyModalProps> = ({
  isOpen,
  policyType,
  onClose,
  onAccepted,
}) => {
  const [title, setTitle] = useState(
    policyType === 'vendor' ? 'UrPlug Vendor Preorder Agreement' : 'UrPlug Customer Preorder Policy'
  );
  const [content, setContent] = useState('');
  const [isDraftStatus, setIsDraftStatus] = useState(false);
  const [versionLabel, setVersionLabel] = useState('');
  const [loading, setLoading] = useState(false);
  const [checked, setChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setLoading(true);
    setError('');
    setChecked(false);
    setIsDraftStatus(false);
    setVersionLabel('');
    const slug = policyType === 'vendor' ? 'vendor-preorder-agreement' : 'customer-preorder-policy';
    fetch(`/api/legal/documents/${slug}`)
      .then((r) => r.json())
      .then((data) => {
        if (data?.document?.title) setTitle(data.document.title);
        const av = data?.activeVersion;
        const publishedId = data?.document?.currentPublishedVersionId;
        setVersionLabel(av?.versionNumber || av?.version || '');
        setIsDraftStatus(!publishedId || av?.status === 'draft' || Boolean(data?.isDraftPreview));
        setContent(av?.markdownContent || av?.contentMarkdown || '');
      })
      .catch(() => setError('Unable to load policy document right now.'))
      .finally(() => setLoading(false));
  }, [isOpen, policyType]);

  if (!isOpen) return null;

  const handleAccept = async () => {
    setSubmitting(true);
    setError('');
    try {
      const token = getAuthSessionToken();
      const res = await fetch('/api/preorder/policy-accept', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          policyType,
          context: policyType === 'vendor' ? 'vendor_preorder_publish' : 'customer_preorder_checkout',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || 'Could not record policy acceptance.');
        return;
      }
      onAccepted?.();
      onClose();
    } catch {
      setError('Network error while recording acceptance.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl border border-[#EAE6F0] flex flex-col max-h-[88vh]">
        <div className="flex items-center justify-between border-b border-[#EAE6F0] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <FileCheck2 className="w-5 h-5 text-[#A981FF]" />
            <div>
              <h3 className="text-base font-bold text-[#24212B]">{title}</h3>
              <p className="text-xs text-[#716B7B]">
                Version-controlled UrPlug Preorder Governance
                {versionLabel ? ` · v${versionLabel}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-[#716B7B] hover:bg-[#FAF8F4] hover:text-[#24212B]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto px-5 py-4 text-xs leading-relaxed text-[#24212B] whitespace-pre-wrap flex-1 space-y-3">
          {isDraftStatus && (
            <div
              data-testid="preorder-policy-draft-notice"
              className="rounded-xl border border-[#FDE68A] bg-[#FEF3C7]/70 px-3.5 py-2.5 text-[11px] text-[#92400E] whitespace-normal"
            >
              <strong>Draft — Pending Legal Review:</strong> This policy version has not yet been published by legal counsel. Acceptance recorded during testing is tagged as a draft preview acknowledgement.
            </div>
          )}
          {loading ? (
            <p className="text-[#716B7B]">Loading policy text...</p>
          ) : (
            content || 'Please review the UrPlug preorder terms before proceeding.'
          )}
        </div>

        <div className="border-t border-[#EAE6F0] bg-[#FAF8F4] px-5 py-4 space-y-3 rounded-b-2xl">
          {error && <p className="text-xs text-[#D9534F] font-medium">{error}</p>}
          <label className="flex items-start gap-2.5 text-xs text-[#24212B] cursor-pointer">
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => setChecked(e.target.checked)}
              className="mt-0.5 rounded border-[#EAE6F0]"
            />
            <span>
              I have read and agree to the <strong>{title}</strong>, including estimated timeline
              disclosures, representative vs actual photo rules, and the 24-hour inspection window
              starting after verified delivery.
            </span>
          </label>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[#EAE6F0] bg-white px-4 py-2 text-xs font-semibold text-[#24212B] hover:bg-[#FAF8F4]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!checked || submitting}
              onClick={handleAccept}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#24212B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#A981FF] disabled:opacity-50 transition-colors"
            >
              <ShieldCheck className="w-4 h-4" />
              {submitting ? 'Recording...' : 'Accept & Continue'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
