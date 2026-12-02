import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Eye,
  FilePlus2,
  FileText,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import {
  archiveAdminLegalVersionApi,
  createAdminLegalDraftApi,
  fetchAdminLegalDocumentsApi,
  fetchAdminPrivacyRequestsApi,
  publishAdminLegalVersionApi,
  updateAdminLegalDraftApi,
  updateAdminPrivacyRequestApi,
  type LegalDocumentVersionDto,
  type LegalDocumentWithVersionsDto,
  type PrivacyRightsRequestDto,
} from '../../utils/apiClient';
import { LegalMarkdownViewer } from '../legal/LegalMarkdownViewer';

interface LegalDocumentsPanelProps {
  isReadOnly: boolean;
  canPublishLegal?: boolean;
  onStatusBanner: (banner: { tone: 'info' | 'warn' | 'error'; text: string }) => void;
}

function detectUnresolvedPlaceholdersLocal(markdown: string, effectiveDateLabel: string): string[] {
  const found = new Set<string>();
  const matches = markdown.match(/\[(?:INSERT|TO BE SUPPLIED|TODO|PLACEHOLDER)[^\]]*\]/gi) || [];
  for (const m of matches) {
    found.add(m.trim());
  }
  if (/Effective date:\s*To be supplied by UrPlug/i.test(markdown)) {
    found.add('Effective date: To be supplied by UrPlug');
  }
  if (!effectiveDateLabel.trim() || /to be supplied|tbd|insert/i.test(effectiveDateLabel)) {
    found.add('Effective date must be supplied before publishing');
  }
  return Array.from(found);
}

export const LegalDocumentsPanel: React.FC<LegalDocumentsPanelProps> = ({
  isReadOnly,
  canPublishLegal = true,
  onStatusBanner,
}) => {
  const [subTab, setSubTab] = useState<'documents' | 'privacy_requests'>('documents');
  const [documents, setDocuments] = useState<LegalDocumentWithVersionsDto[]>([]);
  const [recentAcceptances, setRecentAcceptances] = useState<Array<Record<string, any>>>([]);
  const [selectedDocId, setSelectedDocId] = useState<string>('');
  const [selectedVersionId, setSelectedVersionId] = useState<string>('');
  const [markdownDraft, setMarkdownDraft] = useState('');
  const [effectiveDateLabel, setEffectiveDateLabel] = useState('');
  const [changeSummary, setChangeSummary] = useState('');
  const [requiresReacceptance, setRequiresReacceptance] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  const [privacyRequests, setPrivacyRequests] = useState<PrivacyRightsRequestDto[]>([]);
  const [reqNotes, setReqNotes] = useState<Record<string, string>>({});
  const [reqSavingId, setReqSavingId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [docsRes, privRes] = await Promise.all([
        fetchAdminLegalDocumentsApi(),
        fetchAdminPrivacyRequestsApi(),
      ]);
      if (docsRes.ok && docsRes.data) {
        const list = docsRes.data.documents || [];
        setDocuments(list);
        setRecentAcceptances(docsRes.data.recentAcceptances || []);
        if (list.length > 0 && !selectedDocId) {
          const first = list[0];
          setSelectedDocId(first.id);
          const initialVer =
            first.latestDraftVersion ||
            first.currentPublishedVersion ||
            first.versions?.[0] ||
            null;
          if (initialVer) {
            setSelectedVersionId(initialVer.id);
            setMarkdownDraft(initialVer.markdownContent);
            setEffectiveDateLabel(initialVer.effectiveDateLabel || '');
            setChangeSummary(initialVer.changeSummary || '');
            setRequiresReacceptance(Boolean(initialVer.requiresReacceptance));
          }
        }
      }
      if (privRes.ok && privRes.data) {
        setPrivacyRequests(privRes.data.requests || []);
      }
    } finally {
      setLoading(false);
    }
  }, [selectedDocId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activeDoc = useMemo(
    () => documents.find((d) => d.id === selectedDocId) || documents[0] || null,
    [documents, selectedDocId]
  );

  const activeVersion: LegalDocumentVersionDto | null = useMemo(() => {
    if (!activeDoc?.versions?.length) return null;
    return (
      activeDoc.versions.find((v) => v.id === selectedVersionId) ||
      activeDoc.latestDraftVersion ||
      activeDoc.currentPublishedVersion ||
      activeDoc.versions[0] ||
      null
    );
  }, [activeDoc, selectedVersionId]);

  const selectDocument = (doc: LegalDocumentWithVersionsDto) => {
    setSelectedDocId(doc.id);
    const v = doc.latestDraftVersion || doc.currentPublishedVersion || doc.versions?.[0] || null;
    if (v) {
      setSelectedVersionId(v.id);
      setMarkdownDraft(v.markdownContent);
      setEffectiveDateLabel(v.effectiveDateLabel || '');
      setChangeSummary(v.changeSummary || '');
      setRequiresReacceptance(Boolean(v.requiresReacceptance));
    } else {
      setSelectedVersionId('');
      setMarkdownDraft('');
      setEffectiveDateLabel('');
      setChangeSummary('');
      setRequiresReacceptance(false);
    }
  };

  const selectVersion = (v: LegalDocumentVersionDto) => {
    setSelectedVersionId(v.id);
    setMarkdownDraft(v.markdownContent);
    setEffectiveDateLabel(v.effectiveDateLabel || '');
    setChangeSummary(v.changeSummary || '');
    setRequiresReacceptance(Boolean(v.requiresReacceptance));
  };

  const isDraftEditable = activeVersion?.status === 'draft' && canPublishLegal && !isReadOnly;

  const detectedPlaceholders = useMemo(
    () => detectUnresolvedPlaceholdersLocal(markdownDraft, effectiveDateLabel),
    [markdownDraft, effectiveDateLabel]
  );

  const handleCreateDraft = async () => {
    if (!activeDoc || isReadOnly || !canPublishLegal) return;
    setSaving(true);
    try {
      const baseMarkdown =
        markdownDraft.trim().length >= 40
          ? markdownDraft
          : activeVersion?.markdownContent || `# ${activeDoc.title}\n\n## 1. Overview\nDraft text.`;
      const res = await createAdminLegalDraftApi(activeDoc.id, {
        markdownContent: baseMarkdown,
        effectiveDateLabel: effectiveDateLabel.trim() || 'Effective date: To be supplied by UrPlug',
        changeSummary: changeSummary.trim() || 'New legal review draft',
        requiresReacceptance,
      });
      if (!res.ok || !res.data) {
        onStatusBanner({ tone: 'error', text: res.error || 'Could not create new legal draft.' });
        return;
      }
      onStatusBanner({
        tone: 'info',
        text: `Created editable draft ${res.data.version.versionNumber} for ${activeDoc.title}.`,
      });
      await loadData();
      selectVersion(res.data.version);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDraft = async () => {
    if (!activeVersion || !isDraftEditable) return;
    setSaving(true);
    try {
      const res = await updateAdminLegalDraftApi(activeVersion.id, {
        markdownContent: markdownDraft,
        effectiveDateLabel: effectiveDateLabel.trim(),
        changeSummary: changeSummary.trim() || 'Updated draft',
        requiresReacceptance,
      });
      if (!res.ok || !res.data) {
        onStatusBanner({ tone: 'error', text: res.error || 'Failed to save draft changes.' });
        return;
      }
      onStatusBanner({ tone: 'info', text: `Draft ${res.data.version.versionNumber} saved.` });
      await loadData();
    } finally {
      setSaving(false);
    }
  };

  const handlePublish = async () => {
    if (!activeVersion || !isDraftEditable) return;
    setSaving(true);
    try {
      const saveRes = await updateAdminLegalDraftApi(activeVersion.id, {
        markdownContent: markdownDraft,
        effectiveDateLabel: effectiveDateLabel.trim(),
        changeSummary: changeSummary.trim() || 'Ready for publication',
        requiresReacceptance,
      });
      if (!saveRes.ok) {
        onStatusBanner({ tone: 'error', text: saveRes.error || 'Could not save draft before publishing.' });
        return;
      }
      const res = await publishAdminLegalVersionApi(activeVersion.id, {
        effectiveDateLabel: effectiveDateLabel.trim(),
        requiresReacceptance,
        changeSummary: changeSummary.trim() || 'Published approved version',
      });
      if (!res.ok) {
        onStatusBanner({
          tone: 'error',
          text: res.error || 'Publication blocked: resolve all [INSERT ...] placeholders and effective date first.',
        });
        return;
      }
      onStatusBanner({
        tone: 'info',
        text: `Published ${activeDoc?.title} (${res.data?.version?.versionNumber}). Version is now immutable.`,
      });
      await loadData();
    } finally {
      setSaving(false);
    }
  };

  const handleArchive = async () => {
    if (!activeVersion || isReadOnly || !canPublishLegal) return;
    setSaving(true);
    try {
      const res = await archiveAdminLegalVersionApi(activeVersion.id);
      if (!res.ok) {
        onStatusBanner({ tone: 'error', text: res.error || 'Unable to archive version.' });
        return;
      }
      onStatusBanner({
        tone: 'info',
        text: `Archived version ${activeVersion.versionNumber}.`,
      });
      await loadData();
    } finally {
      setSaving(false);
    }
  };

  const handleUpdatePrivacyRequest = async (
    reqItem: PrivacyRightsRequestDto,
    status: PrivacyRightsRequestDto['status']
  ) => {
    if (isReadOnly || !canPublishLegal) return;
    const notes = (reqNotes[reqItem.id] || '').trim() || `Marked ${status} by Legal & Privacy team.`;
    setReqSavingId(reqItem.id);
    try {
      const res = await updateAdminPrivacyRequestApi(reqItem.id, {
        status,
        resolutionNotes: notes,
      });
      if (!res.ok) {
        onStatusBanner({ tone: 'error', text: res.error || 'Could not update privacy request.' });
        return;
      }
      onStatusBanner({ tone: 'info', text: `Privacy request ${reqItem.id} updated to ${status}.` });
      await loadData();
    } finally {
      setReqSavingId(null);
    }
  };

  return (
    <div className="space-y-5 text-xs">
      <section className="bg-white rounded-xl border border-[#EAE6F0] p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
            <Scale className="w-4 h-4 text-[#A981FF]" />
            UrPlug Legal Documents CMS &amp; Privacy Rights
          </h2>
          <p className="text-[#716B7B] mt-0.5">
            Counsel-drafted templates ship as Drafts until every <code className="font-mono">[INSERT ...]</code> placeholder and effective date is supplied. Published versions are immutable.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('documents')}
            className={`px-3 py-1.5 rounded-lg font-medium border ${
              subTab === 'documents'
                ? 'bg-[#24212B] text-white border-[#24212B]'
                : 'bg-white text-[#4A4356] border-[#EAE6F0]'
            }`}
          >
            Legal Documents ({documents.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('privacy_requests')}
            className={`px-3 py-1.5 rounded-lg font-medium border ${
              subTab === 'privacy_requests'
                ? 'bg-[#24212B] text-white border-[#24212B]'
                : 'bg-white text-[#4A4356] border-[#EAE6F0]'
            }`}
          >
            Privacy Rights Queue ({privacyRequests.filter((r) => r.status === 'pending').length})
          </button>
        </div>
      </section>

      {subTab === 'documents' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Document Selector & Versions */}
          <aside className="lg:col-span-4 space-y-4">
            <div className="bg-white rounded-xl border border-[#EAE6F0] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#EAE6F0] font-semibold text-[#211B2B]">
                Managed Legal Documents
              </div>
              <div className="divide-y divide-[#EAE6F0]">
                {documents.map((doc) => {
                  const selected = doc.id === activeDoc?.id;
                  const pub = doc.currentPublishedVersion;
                  const draft = doc.latestDraftVersion;
                  return (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => selectDocument(doc)}
                      className={`w-full text-left px-4 py-3 transition-colors ${
                        selected ? 'bg-[#FAF8F4]' : 'bg-white hover:bg-[#FAF9FC]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#211B2B]">{doc.title}</span>
                        <span className="text-[11px] font-medium text-[#5B37B7]">
                          {pub ? `Live ${pub.versionNumber}` : draft ? 'Draft only' : 'Empty'}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#716B7B] mt-0.5 line-clamp-2">{doc.summary}</p>
                      <div className="text-[11px] text-[#716B7B] mt-1">
                        Audience: {doc.audience} · {(doc.versions || []).length} version(s)
                      </div>
                    </button>
                  );
                })}
                {!loading && documents.length === 0 && (
                  <div className="p-4 text-[#716B7B]">No legal documents configured.</div>
                )}
              </div>
            </div>

            {activeDoc && (
              <div className="bg-white rounded-xl border border-[#EAE6F0] overflow-hidden">
                <div className="px-4 py-3 border-b border-[#EAE6F0] flex items-center justify-between">
                  <span className="font-semibold text-[#211B2B]">Version History</span>
                  {canPublishLegal && !isReadOnly && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleCreateDraft()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#A981FF] text-white font-medium hover:bg-[#9366FA] disabled:opacity-50"
                    >
                      <FilePlus2 className="w-3.5 h-3.5" /> New Draft
                    </button>
                  )}
                </div>
                <div className="divide-y divide-[#EAE6F0] max-h-64 overflow-y-auto">
                  {(activeDoc.versions || []).map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => selectVersion(v)}
                      className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-2 ${
                        v.id === activeVersion?.id ? 'bg-[#FAF8F4]' : 'hover:bg-[#FAF9FC]'
                      }`}
                    >
                      <div>
                        <div className="font-semibold text-[#211B2B]">
                          {v.versionNumber} ·{' '}
                          <span className="capitalize">
                            {v.status}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#716B7B]">
                          {v.changeSummary || 'No summary'}
                        </div>
                      </div>
                      {v.unresolvedPlaceholders.length > 0 && (
                        <span className="text-[11px] text-[#B45309] font-medium">
                          {v.unresolvedPlaceholders.length} placeholder(s)
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="bg-white rounded-xl border border-[#EAE6F0] p-4 space-y-2">
              <h3 className="font-semibold text-[#211B2B]">Recent User Acceptances</h3>
              <div className="space-y-1.5 max-h-48 overflow-y-auto text-[11px] text-[#4A4356]">
                {recentAcceptances.slice(0, 8).map((acc) => (
                  <div key={acc.id} className="border-b border-[#EAE6F0] pb-1.5">
                    <span className="font-medium text-[#211B2B]">{acc.subjectRole}</span> accepted{' '}
                    <span className="font-mono">{acc.versionNumber}</span> ({acc.acceptanceContext})
                    <div className="text-[#716B7B]">{new Date(acc.acceptedAt).toLocaleString()}</div>
                  </div>
                ))}
                {recentAcceptances.length === 0 && (
                  <div className="text-[#716B7B]">No acceptances recorded yet.</div>
                )}
              </div>
            </div>
          </aside>

          {/* Split Editor + Safe Live JSX Preview */}
          <div className="lg:col-span-8 space-y-4">
            {activeDoc && activeVersion ? (
              <div className="bg-white rounded-xl border border-[#EAE6F0] overflow-hidden">
                <div className="px-5 py-4 border-b border-[#EAE6F0] flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <FileText className="w-4 h-4 text-[#A981FF]" />
                      <h3 className="text-sm font-semibold text-[#211B2B]">
                        {activeDoc.title} — {activeVersion.versionNumber}
                      </h3>
                      <span
                        className={`text-[11px] font-semibold uppercase tracking-wide ${
                          activeVersion.status === 'published'
                            ? 'text-[#238653]'
                            : activeVersion.status === 'draft'
                            ? 'text-[#B45309]'
                            : 'text-[#716B7B]'
                        }`}
                      >
                        {activeVersion.status}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#716B7B] mt-0.5">
                      {activeVersion.status === 'published'
                        ? 'Published versions are immutable. Click "New Draft" to prepare an updated revision.'
                        : activeVersion.status === 'archived'
                        ? 'Archived historical version (read-only).'
                        : 'Editable draft. Resolve every placeholder before publishing live.'}
                    </p>
                  </div>

                  {canPublishLegal && !isReadOnly && (
                    <div className="flex flex-wrap items-center gap-2">
                      {isDraftEditable && (
                        <>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleSaveDraft()}
                            className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white font-medium text-[#211B2B] hover:border-[#A981FF]"
                          >
                            Save Draft
                          </button>
                          <button
                            type="button"
                            disabled={saving || detectedPlaceholders.length > 0}
                            onClick={() => void handlePublish()}
                            title={
                              detectedPlaceholders.length > 0
                                ? 'Resolve all placeholders and effective date before publishing'
                                : 'Publish version live'
                            }
                            className="px-3 py-1.5 rounded-lg bg-[#24212B] text-white font-semibold hover:bg-[#3A3545] disabled:opacity-50"
                          >
                            Publish Version
                          </button>
                        </>
                      )}
                      {activeVersion.status === 'published' && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleArchive()}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white text-[#4A4356]"
                        >
                          <Archive className="w-3.5 h-3.5" /> Archive
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Unresolved Placeholder Blocking Notice */}
                {detectedPlaceholders.length > 0 && activeVersion.status === 'draft' && (
                  <div className="mx-5 mt-4 p-3.5 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#D97706]" />
                    <div className="space-y-1">
                      <div className="font-semibold">
                        Publication blocked until counsel placeholders are completed:
                      </div>
                      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
                        {detectedPlaceholders.map((p) => (
                          <span key={p} className="font-mono">
                            • {p}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                <div className="p-5 space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-[#4A4356] mb-1">
                        Effective Date Label
                      </label>
                      <input
                        type="text"
                        disabled={!isDraftEditable}
                        value={effectiveDateLabel}
                        onChange={(e) => setEffectiveDateLabel(e.target.value)}
                        placeholder="e.g., Effective Date: 1 December 2026"
                        className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC] disabled:opacity-70"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-[#4A4356] mb-1">
                        Change Summary / Revision Note
                      </label>
                      <input
                        type="text"
                        disabled={!isDraftEditable}
                        value={changeSummary}
                        onChange={(e) => setChangeSummary(e.target.value)}
                        placeholder="Summary of legal or policy updates..."
                        className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC] disabled:opacity-70"
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-[#211B2B] cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!isDraftEditable}
                      checked={requiresReacceptance}
                      onChange={(e) => setRequiresReacceptance(e.target.checked)}
                      className="rounded border-[#EAE6F0]"
                    />
                    <span>
                      Require existing customers/vendors to re-accept upon next sign-in (material terms change)
                    </span>
                  </label>

                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 pt-2">
                    <div>
                      <div className="font-semibold text-[#211B2B] mb-1.5">
                        Markdown Source
                      </div>
                      <textarea
                        rows={18}
                        disabled={!isDraftEditable}
                        value={markdownDraft}
                        onChange={(e) => setMarkdownDraft(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] font-mono text-[11px] leading-relaxed disabled:opacity-75"
                      />
                    </div>
                    <div>
                      <div className="font-semibold text-[#211B2B] mb-1.5 flex items-center gap-1.5">
                        <Eye className="w-3.5 h-3.5 text-[#A981FF]" />
                        Rendered Reader Preview
                      </div>
                      <div className="h-[360px] overflow-y-auto p-4 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4]">
                        <LegalMarkdownViewer markdown={markdownDraft} />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="bg-white rounded-xl border border-[#EAE6F0] p-8 text-center text-[#716B7B]">
                Select a legal document from the left panel to review drafts, placeholders, and published versions.
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'privacy_requests' && (
        <section className="bg-white rounded-xl border border-[#EAE6F0] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#EAE6F0]">
            <h3 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#A981FF]" />
              NDPA Data Subject / Privacy Rights Requests
            </h3>
            <p className="text-[#716B7B] mt-0.5">
              Handle access, correction, deletion, restriction, consent withdrawal, and objection requests within statutory timelines.
            </p>
          </div>
          <div className="divide-y divide-[#EAE6F0]">
            {privacyRequests.map((reqItem) => (
              <div key={reqItem.id} className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="font-semibold text-[#211B2B] flex flex-wrap items-center gap-2">
                    <span className="uppercase">{reqItem.requestType.replace(/_/g, ' ')}</span>
                    <span className="text-[#716B7B] font-normal">· {reqItem.email}</span>
                    <span className="text-[11px] font-semibold text-[#5B37B7] capitalize">
                      · {reqItem.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <p className="text-[#4A4356]">{reqItem.details}</p>
                  {reqItem.resolutionNotes && (
                    <p className="text-[11px] text-[#238653] flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" /> {reqItem.resolutionNotes}
                    </p>
                  )}
                  <div className="text-[11px] text-[#716B7B]">
                    Submitted {new Date(reqItem.createdAt).toLocaleString()}
                  </div>
                </div>
                {canPublishLegal && !isReadOnly && (
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                    <input
                      type="text"
                      value={reqNotes[reqItem.id] ?? ''}
                      onChange={(e) =>
                        setReqNotes((prev) => ({ ...prev, [reqItem.id]: e.target.value }))
                      }
                      placeholder="Resolution notes..."
                      className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC] min-w-[210px]"
                    />
                    <button
                      type="button"
                      disabled={reqSavingId === reqItem.id}
                      onClick={() => void handleUpdatePrivacyRequest(reqItem, 'in_review')}
                      className="px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white font-medium"
                    >
                      In Review
                    </button>
                    <button
                      type="button"
                      disabled={reqSavingId === reqItem.id}
                      onClick={() => void handleUpdatePrivacyRequest(reqItem, 'completed')}
                      className="px-2.5 py-1.5 rounded-lg bg-[#238653] text-white font-medium"
                    >
                      Complete
                    </button>
                    <button
                      type="button"
                      disabled={reqSavingId === reqItem.id}
                      onClick={() => void handleUpdatePrivacyRequest(reqItem, 'rejected')}
                      className="px-2.5 py-1.5 rounded-lg border border-[#FED7D7] bg-[#FFF5F5] text-[#C53030] font-medium"
                    >
                      Reject
                    </button>
                  </div>
                )}
              </div>
            ))}
            {privacyRequests.length === 0 && (
              <div className="p-8 text-center text-[#716B7B]">
                No data subject privacy rights requests submitted yet.
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
};

export default LegalDocumentsPanel;
