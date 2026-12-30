import { useMemo, useState } from 'react';
import {
  ExternalLink,
  Languages,
  Loader2,
  PhoneCall,
  Plus,
  Trash2,
} from 'lucide-react';
import { AiAutofillBar } from './AiAutofillBar';
import type {
  BriefAnalysis,
  EntityLink,
  HumintSource,
  InfoCredibility,
  IntelCase,
  IntelEntity,
  MapPin,
  OsintTab,
  SourceReliability,
} from '../types/intel';
import {
  CREDIBILITY_SCALE,
  getAdmiraltyCode,
  getAdmiraltyTone,
  RELIABILITY_SCALE,
} from '../utils/admiralty';
import { buildOsintPivots, parseEmailHeaders } from '../utils/forensics';
import { nowIstDate } from '../utils/time';
import {
  compassDirection,
  decimalToDMS,
  dmsToDecimal,
  haversineDistanceKm,
  initialBearingDeg,
  isValidLatLng,
  midpointLatLng,
  toGridLocator,
} from '../utils/geo';
import { LinkGraphPanel } from './LinkGraphPanel';
import { AiDraftNotice } from './AiDraftNotice';
import type { CommsHubContext } from './LiveCommsModal';
import { AdmiraltyGridGraphic, SectionMasthead } from './ExecutiveGraphics';

interface OsintHumintViewProps {
  activeTab: OsintTab;
  onTabChange: (tab: OsintTab) => void;
  cases: IntelCase[];
  activeCaseId: string;
  pins: MapPin[];
  sources: HumintSource[];
  entities: IntelEntity[];
  links: EntityLink[];
  onAddSource: (src: Omit<HumintSource, 'id' | 'handlerId'>) => void;
  onDeleteSource: (id: string) => void;
  onAddEntity: (entity: Omit<IntelEntity, 'id'>) => void;
  onDeleteEntity: (id: string) => void;
  onAddLink: (link: Omit<EntityLink, 'id'>) => void;
  onDeleteLink: (id: string) => void;
  onSaveAnalysisToCase: (caseId: string, text: string) => void;
  onSendSourceToInvestigation?: (src: HumintSource) => void;
  onOpenComms: (ctx: CommsHubContext) => void;
  onNotify: (msg: string) => void;
}

const SAMPLE_HEADERS = [
  'Return-Path: <dispatch@port-bulletin.example>',
  'Received: from mail-eu2.port-bulletin.example (mail-eu2.port-bulletin.example [198.51.100.44])',
  '  by mx.meridian-desk.example with ESMTPS id 94827AB; Thu, 24 Dec 2026 11:04:12 +0000',
  'Received: from app01.port-bulletin.example ([203.0.113.19])',
  '  by mail-eu2.port-bulletin.example with SMTP; Thu, 24 Dec 2026 11:03:58 +0000',
  'Authentication-Results: mx.meridian-desk.example; spf=pass dkim=pass dmarc=pass',
  'From: Port Advisory <dispatch@port-bulletin.example>',
  'To: research@meridian-desk.example',
  'Subject: Revised Outer Anchorage Window — Maasvlakte Sector',
  'Date: Thu, 24 Dec 2026 11:03:55 +0000',
  'Message-ID: <20261224110355.019@port-bulletin.example>',
  '',
  'Advisory body omitted for header forensics.',
].join('\n');

const TABS: Array<{ id: OsintTab; label: string }> = [
  { id: 'admiralty', label: 'HUMINT Matrix' },
  { id: 'headers', label: 'Header Forensics' },
  { id: 'geo', label: 'Geo & Bearing' },
  { id: 'pivots', label: 'OSINT Pivots' },
  { id: 'graph', label: 'Link Graph' },
  { id: 'synthesis', label: 'Note Synthesis' },
];

export function OsintHumintView({
  activeTab,
  onTabChange,
  cases,
  activeCaseId,
  pins,
  sources,
  entities,
  links,
  onAddSource,
  onDeleteSource,
  onAddEntity,
  onDeleteEntity,
  onAddLink,
  onDeleteLink,
  onSaveAnalysisToCase,
  onSendSourceToInvestigation,
  onOpenComms,
  onNotify,
}: OsintHumintViewProps) {
  // HUMINT state
  const [codename, setCodename] = useState('');
  const [roleDesc, setRoleDesc] = useState('');
  const [reliability, setReliability] = useState<SourceReliability>('B');
  const [credibility, setCredibility] = useState<InfoCredibility>('2');
  const [corroboration, setCorroboration] = useState<HumintSource['corroborationStatus']>('Pending Check');
  const [linkedPinId, setLinkedPinId] = useState('');
  const [debriefSummary, setDebriefSummary] = useState('');
  const [handlingNotes, setHandlingNotes] = useState('');
  const [humintError, setHumintError] = useState<string | null>(null);

  // Header forensics state
  const [rawHeaders, setRawHeaders] = useState('');
  const [parsedHeaders, setParsedHeaders] = useState<ReturnType<typeof parseEmailHeaders> | null>(
    null
  );

  // Geo & Bearing state
  const [decLat, setDecLat] = useState('51.9542');
  const [decLng, setDecLng] = useState('4.0226');
  const [dmsDeg, setDmsDeg] = useState('51');
  const [dmsMin, setDmsMin] = useState('57');
  const [dmsSec, setDmsSec] = useState('15.12');
  const [dmsHem, setDmsHem] = useState<'N' | 'S' | 'E' | 'W'>('N');
  const [pinAId, setPinAId] = useState(pins[0]?.id ?? '');
  const [pinBId, setPinBId] = useState(pins[1]?.id ?? '');

  // OSINT Pivots state
  const [pivotInput, setPivotInput] = useState('');
  const pivotResult = useMemo(() => buildOsintPivots(pivotInput), [pivotInput]);

  // AI Note Synthesis state
  const [notesInput, setNotesInput] = useState('');
  const [synthCaseId, setSynthCaseId] = useState(activeCaseId);
  const [synthLoading, setSynthLoading] = useState(false);
  const [synthError, setSynthError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<BriefAnalysis | null>(null);

  const handleAddHumint = (e: React.FormEvent) => {
    e.preventDefault();
    if (!codename.trim() || !debriefSummary.trim()) {
      setHumintError('Enter both a source codename and debrief summary.');
      return;
    }
    onAddSource({
      caseId: activeCaseId,
      codename: codename.trim().toUpperCase(),
      roleDescription: roleDesc.trim() || 'Field contact',
      reliability,
      credibility,
      lastContact: nowIstDate(),
      linkedPinId: linkedPinId || undefined,
      debriefSummary: debriefSummary.trim(),
      handlingNotes: handlingNotes.trim() || 'Verify via independent channel.',
      corroborationStatus: corroboration,
    });
    setCodename('');
    setRoleDesc('');
    setDebriefSummary('');
    setHandlingNotes('');
    setHumintError(null);
    onNotify('Logged HUMINT source assessment.');
  };

  const handleRunSynthesis = async (e: React.FormEvent) => {
    e.preventDefault();
    if (notesInput.trim().length < 20) {
      setSynthError('Paste at least 20 characters of raw notes or source text.');
      return;
    }
    setSynthLoading(true);
    setSynthError(null);
    const selectedCase = cases.find((c) => c.id === synthCaseId);
    try {
      const response = await fetch('/api/intel/brief', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          notes: notesInput,
          caseContext: selectedCase ? `${selectedCase.code}: ${selectedCase.title}` : '',
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setSynthError(data?.error || 'Could not synthesize notes.');
        return;
      }
      setAnalysis(data.analysis);
    } catch {
      setSynthError('Network error contacting synthesis service.');
    } finally {
      setSynthLoading(false);
    }
  };

  const pinA = pins.find((p) => p.id === pinAId);
  const pinB = pins.find((p) => p.id === pinBId);
  const distResult =
    pinA && pinB
      ? {
          km: haversineDistanceKm(pinA, pinB),
          bearing: initialBearingDeg(pinA, pinB),
          dir: compassDirection(initialBearingDeg(pinA, pinB)),
          mid: midpointLatLng(pinA, pinB),
        }
      : null;

  const latNum = Number(decLat);
  const lngNum = Number(decLng);
  const validDec = isValidLatLng(latNum, lngNum);
  const dmsConverted = dmsToDecimal(
    Number(dmsDeg) || 0,
    Number(dmsMin) || 0,
    Number(dmsSec) || 0,
    dmsHem
  );

  const corroboratedCount = sources.filter((s) => s.corroborationStatus === 'Corroborated').length;
  const reliableCount = sources.filter((s) => s.reliability === 'A' || s.reliability === 'B').length;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <div className="space-y-4">
        <SectionMasthead
          kicker={
            activeTab === 'graph'
              ? 'Module 08 · Entity Relationships · Link Graph'
              : 'Module 02 · Open-Source & Human Source Verification'
          }
          title="OSINT & HUMINT Analytical Centre"
          description="Structured Admiralty source evaluation, email header forensics, geodesic coordinate calculations, OSINT pivot builders, entity link analysis, and note synthesis."
          actions={
            <>
              <button
                type="button"
                onClick={() => {
                  const activeCase = cases.find((c) => c.id === activeCaseId);
                  onOpenComms({
                    roomLabel: activeCase ? `${activeCase.code}-osint` : 'osint-debrief',
                    initialTab: 'video',
                    initialText: `OSINT/HUMINT debrief session for ${activeCase?.title ?? 'active investigation'}.`,
                  });
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F4C5C] hover:bg-[#146175] text-white text-xs font-medium whitespace-nowrap transition-colors"
              >
                <PhoneCall className="h-3.5 w-3.5 text-teal-200" />
                Call / Video
              </button>
              <button
                type="button"
                onClick={() => {
                  const activeCase = cases.find((c) => c.id === activeCaseId);
                  onOpenComms({
                    roomLabel: activeCase ? `${activeCase.code}-translate` : 'osint-translate',
                    initialTab: 'translate',
                  });
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/15 bg-white/[0.06] hover:bg-white/[0.12] text-white text-xs font-medium whitespace-nowrap transition-colors"
              >
                <Languages className="h-3.5 w-3.5 text-teal-300" />
                Live Translate
              </button>
            </>
          }
          graphic={<AdmiraltyGridGraphic sources={sources} />}
          metrics={[
            {
              label: 'HUMINT Sources',
              value: sources.length,
              detail: `${reliableCount} rated A–B`,
            },
            {
              label: 'Corroborated',
              value: corroboratedCount,
              detail: 'Multi-source verified',
              tone: 'emerald',
            },
            {
              label: 'Entity Graph',
              value: `${entities.length} / ${links.length}`,
              detail: 'Nodes / relationship edges',
              tone: 'teal',
            },
            {
              label: 'Linked Atlas Pins',
              value: pins.length,
              detail: 'Spatial coordinates available',
            },
          ]}
        />

        <div
          role="tablist"
          aria-label="OSINT and HUMINT tools"
          className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto max-w-full"
        >
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => onTabChange(tab.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white text-[#0F172A] shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 1. HUMINT ADMIRALTY MATRIX */}
      {activeTab === 'admiralty' && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
          <div className="xl:col-span-2 space-y-6">
            <div className="bg-white border border-[#E2E6EA] rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E2E6EA] flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  Logged Sources ({sources.length})
                </h2>
                <span className="text-xs text-slate-500">NATO Admiralty 6×6 System</span>
              </div>
              {sources.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  No HUMINT sources logged yet. Use the assessment form to record a debrief.
                </div>
              ) : (
                <div className="divide-y divide-[#E2E6EA]">
                  {sources.map((src) => {
                    const tone = getAdmiraltyTone(src.reliability, src.credibility);
                    const toneClass =
                      tone === 'strong'
                        ? 'text-emerald-700'
                        : tone === 'caution'
                        ? 'text-red-700'
                        : tone === 'unknown'
                        ? 'text-slate-500'
                        : 'text-amber-700';
                    const linkedPin = pins.find((p) => p.id === src.linkedPinId);

                    return (
                      <div key={src.id} className="p-5 space-y-2">
                        <div className="flex items-start justify-between gap-4">
                          <div>
                            <div className="flex items-center gap-2.5">
                              <h3 className="text-sm font-semibold text-slate-900 font-mono">
                                {src.codename}
                              </h3>
                              <span className={`font-mono text-xs font-semibold ${toneClass}`}>
                                Grade {getAdmiraltyCode(src.reliability, src.credibility)}
                              </span>
                              <span className="text-xs text-slate-500">
                                {src.corroborationStatus}
                              </span>
                            </div>
                            <p className="mt-0.5 text-xs text-slate-500">
                              {src.roleDescription} · Last contact {src.lastContact}
                              {linkedPin ? ` · ${linkedPin.title}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {onSendSourceToInvestigation && (
                              <button
                                type="button"
                                onClick={() => onSendSourceToInvestigation(src)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border border-[#0F4C5C] bg-[#0F4C5C] text-white hover:bg-[#0A3642] whitespace-nowrap"
                              >
                                <Plus className="h-3 w-3" />
                                To Investigation
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onDeleteSource(src.id)}
                              aria-label={`Delete source ${src.codename}`}
                              className="p-1 text-slate-400 hover:text-red-600 rounded"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                        <p className="text-sm text-slate-700 leading-relaxed">
                          {src.debriefSummary}
                        </p>
                        <p className="text-xs text-slate-500">
                          Handling: {src.handlingNotes}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Reference Grid */}
            <div className="bg-white border border-[#E2E6EA] rounded-lg p-5 grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <h3 className="text-xs font-semibold text-slate-900 mb-2">
                  Source Reliability (A–F)
                </h3>
                <dl className="space-y-1.5 text-xs">
                  {(Object.keys(RELIABILITY_SCALE) as SourceReliability[]).map((key) => (
                    <div key={key} className="flex gap-2">
                      <dt className="font-mono font-semibold text-[#0F4C5C] w-4">{key}</dt>
                      <dd className="text-slate-600">
                        <span className="font-medium text-slate-900">
                          {RELIABILITY_SCALE[key].label}:
                        </span>{' '}
                        {RELIABILITY_SCALE[key].description}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
              <div>
                <h3 className="text-xs font-semibold text-slate-900 mb-2">
                  Information Credibility (1–6)
                </h3>
                <dl className="space-y-1.5 text-xs">
                  {(Object.keys(CREDIBILITY_SCALE) as InfoCredibility[]).map((key) => (
                    <div key={key} className="flex gap-2">
                      <dt className="font-mono font-semibold text-[#0F4C5C] w-4">{key}</dt>
                      <dd className="text-slate-600">
                        <span className="font-medium text-slate-900">
                          {CREDIBILITY_SCALE[key].label}:
                        </span>{' '}
                        {CREDIBILITY_SCALE[key].description}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
          </div>

          {/* Add Source Form */}
          <form
            onSubmit={handleAddHumint}
            className="bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-3"
          >
            <h2 className="font-display text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <Plus className="h-4 w-4 text-[#0F4C5C]" />
              Log Source Debrief
            </h2>
            <AiAutofillBar
              kind="humint"
              placeholder="Paste debrief note to auto-grade & fill..."
              seedPrompt={debriefSummary}
              onNotify={onNotify}
              onFill={(f) => {
                if (typeof f.codename === 'string') setCodename(f.codename.toUpperCase());
                if (typeof f.roleDescription === 'string') setRoleDesc(f.roleDescription);
                if (
                  typeof f.reliability === 'string' &&
                  ['A', 'B', 'C', 'D', 'E', 'F'].includes(f.reliability)
                ) {
                  setReliability(f.reliability as SourceReliability);
                }
                if (
                  typeof f.credibility === 'string' &&
                  ['1', '2', '3', '4', '5', '6'].includes(f.credibility)
                ) {
                  setCredibility(f.credibility as InfoCredibility);
                }
                if (typeof f.summary === 'string') setDebriefSummary(f.summary);
                setHumintError(null);
              }}
            />
            {humintError && (
              <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-2.5 py-1.5">
                {humintError}
              </p>
            )}
            <div>
              <label htmlFor="humint-codename" className="block text-xs font-medium text-slate-700 mb-1">
                Codename
              </label>
              <input
                id="humint-codename"
                type="text"
                value={codename}
                onChange={(e) => setCodename(e.target.value)}
                placeholder="e.g. QUAYSIDE"
                className="w-full text-sm font-mono border border-[#E2E6EA] rounded-md px-3 py-2"
              />
            </div>
            <div>
              <label htmlFor="humint-role" className="block text-xs font-medium text-slate-700 mb-1">
                Access / Role Description
              </label>
              <input
                id="humint-role"
                type="text"
                value={roleDesc}
                onChange={(e) => setRoleDesc(e.target.value)}
                placeholder="e.g. Dock logistics coordinator"
                className="w-full text-sm border border-[#E2E6EA] rounded-md px-3 py-2"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="humint-rel" className="block text-xs font-medium text-slate-700 mb-1">
                  Reliability
                </label>
                <select
                  id="humint-rel"
                  value={reliability}
                  onChange={(e) => setReliability(e.target.value as SourceReliability)}
                  className="w-full text-xs bg-white border border-[#E2E6EA] rounded-md px-2 py-2"
                >
                  {(Object.keys(RELIABILITY_SCALE) as SourceReliability[]).map((k) => (
                    <option key={k} value={k}>
                      {k} — {RELIABILITY_SCALE[k].label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="humint-cred" className="block text-xs font-medium text-slate-700 mb-1">
                  Credibility
                </label>
                <select
                  id="humint-cred"
                  value={credibility}
                  onChange={(e) => setCredibility(e.target.value as InfoCredibility)}
                  className="w-full text-xs bg-white border border-[#E2E6EA] rounded-md px-2 py-2"
                >
                  {(Object.keys(CREDIBILITY_SCALE) as InfoCredibility[]).map((k) => (
                    <option key={k} value={k}>
                      {k} — {CREDIBILITY_SCALE[k].label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="humint-status" className="block text-xs font-medium text-slate-700 mb-1">
                  Corroboration
                </label>
                <select
                  id="humint-status"
                  value={corroboration}
                  onChange={(e) =>
                    setCorroboration(e.target.value as HumintSource['corroborationStatus'])
                  }
                  className="w-full text-xs bg-white border border-[#E2E6EA] rounded-md px-2 py-2"
                >
                  <option value="Pending Check">Pending Check</option>
                  <option value="Corroborated">Corroborated</option>
                  <option value="Single Source">Single Source</option>
                </select>
              </div>
              <div>
                <label htmlFor="humint-pin" className="block text-xs font-medium text-slate-700 mb-1">
                  Linked Map Pin
                </label>
                <select
                  id="humint-pin"
                  value={linkedPinId}
                  onChange={(e) => setLinkedPinId(e.target.value)}
                  className="w-full text-xs bg-white border border-[#E2E6EA] rounded-md px-2 py-2"
                >
                  <option value="">None</option>
                  {pins.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="humint-summary" className="block text-xs font-medium text-slate-700 mb-1">
                Debrief Summary
              </label>
              <textarea
                id="humint-summary"
                rows={3}
                value={debriefSummary}
                onChange={(e) => setDebriefSummary(e.target.value)}
                placeholder="Record exact claims separately from assessment..."
                className="w-full text-sm border border-[#E2E6EA] rounded-md px-3 py-2"
              />
            </div>
            <div>
              <label htmlFor="humint-handling" className="block text-xs font-medium text-slate-700 mb-1">
                Handling / Verification Note
              </label>
              <input
                id="humint-handling"
                type="text"
                value={handlingNotes}
                onChange={(e) => setHandlingNotes(e.target.value)}
                placeholder="Next corroboration step"
                className="w-full text-sm border border-[#E2E6EA] rounded-md px-3 py-2"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-lg bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-sm font-medium"
            >
              Save Assessment ({reliability}
              {credibility})
            </button>
          </form>
        </div>
      )}

      {/* 2. HEADER FORENSICS */}
      {activeTab === 'headers' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          <div className="bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Raw Email Header Input
              </h2>
              <button
                type="button"
                onClick={() => {
                  setRawHeaders(SAMPLE_HEADERS);
                  setParsedHeaders(parseEmailHeaders(SAMPLE_HEADERS));
                }}
                className="text-xs font-medium text-[#0F4C5C] hover:underline"
              >
                Load sample header
              </button>
            </div>
            <textarea
              rows={12}
              value={rawHeaders}
              onChange={(e) => setRawHeaders(e.target.value)}
              aria-label="Raw email headers"
              placeholder="Paste raw RFC 5322 email headers here (processed locally in your browser)..."
              className="w-full font-mono text-xs border border-[#E2E6EA] rounded-lg p-3 focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
            />
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-slate-500">Parsed locally; headers never leave your device.</p>
              <button
                type="button"
                onClick={() => setParsedHeaders(parseEmailHeaders(rawHeaders))}
                className="px-4 py-2 rounded-lg bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-medium whitespace-nowrap"
              >
                Parse Headers
              </button>
            </div>
          </div>

          <div className="bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-4">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Parsed Trace &amp; Authentication
            </h2>
            {!parsedHeaders ? (
              <p className="text-sm text-slate-500">
                Paste raw headers or load the sample header to inspect SPF, DKIM, DMARC verdicts,
                IP addresses, and chronological relay hops.
              </p>
            ) : (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-3 gap-3 border-y border-[#E2E6EA] py-3">
                  {(['spf', 'dkim', 'dmarc'] as const).map((k) => {
                    const v = parsedHeaders.authResults[k];
                    const cls =
                      v === 'pass'
                        ? 'text-emerald-700 font-semibold'
                        : v === 'fail' || v === 'softfail'
                        ? 'text-red-700 font-semibold'
                        : 'text-slate-600 font-medium';
                    return (
                      <div key={k}>
                        <p className="text-slate-500 uppercase">{k}</p>
                        <p className={`mt-0.5 font-mono ${cls}`}>{v}</p>
                      </div>
                    );
                  })}
                </div>

                <dl className="space-y-1.5">
                  <div className="grid grid-cols-4 gap-2">
                    <dt className="text-slate-500">From</dt>
                    <dd className="col-span-3 font-mono text-slate-900 break-all">
                      {parsedHeaders.from || '—'}
                    </dd>
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    <dt className="text-slate-500">Return-Path</dt>
                    <dd className="col-span-3 font-mono text-slate-900 break-all">
                      {parsedHeaders.returnPath || '—'}
                    </dd>
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    <dt className="text-slate-500">Subject</dt>
                    <dd className="col-span-3 text-slate-900">{parsedHeaders.subject || '—'}</dd>
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    <dt className="text-slate-500">Date</dt>
                    <dd className="col-span-3 font-mono text-slate-900">
                      {parsedHeaders.date || '—'}
                    </dd>
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    <dt className="text-slate-500">Unique IPs</dt>
                    <dd className="col-span-3 font-mono text-[#0F4C5C]">
                      {parsedHeaders.uniqueIps.length > 0
                        ? parsedHeaders.uniqueIps.join(', ')
                        : 'None detected'}
                    </dd>
                  </div>
                </dl>

                <div className="space-y-2 pt-2 border-t border-[#E2E6EA]">
                  <h3 className="font-semibold text-slate-900">
                    Relay Hop Chain ({parsedHeaders.hops.length})
                  </h3>
                  {parsedHeaders.hops.length === 0 ? (
                    <p className="text-slate-500">No Received headers found.</p>
                  ) : (
                    <ol className="space-y-2">
                      {parsedHeaders.hops.map((hop) => (
                        <li
                          key={hop.index}
                          className="bg-[#F8F9FA] border border-[#E2E6EA] rounded-md p-2.5 font-mono text-[11px] space-y-0.5"
                        >
                          <div className="text-slate-900 font-medium">
                            Hop {hop.index}: {hop.fromHost} → {hop.byHost}
                          </div>
                          {hop.ipv4s.length > 0 && (
                            <div className="text-[#0F4C5C]">IP: {hop.ipv4s.join(', ')}</div>
                          )}
                          {hop.timestamp && <div className="text-slate-500">{hop.timestamp}</div>}
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. GEO & BEARING */}
      {activeTab === 'geo' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          <div className="bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-5">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Coordinate Converter (Decimal ↔ DMS &amp; Grid)
            </h2>
            <div className="space-y-3 pb-5 border-b border-[#E2E6EA]">
              <p className="text-xs font-medium text-slate-700">Decimal Degrees → DMS</p>
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="text"
                  value={decLat}
                  onChange={(e) => setDecLat(e.target.value)}
                  aria-label="Decimal latitude"
                  placeholder="Latitude"
                  className="text-sm font-mono border border-[#E2E6EA] rounded-md px-3 py-2"
                />
                <input
                  type="text"
                  value={decLng}
                  onChange={(e) => setDecLng(e.target.value)}
                  aria-label="Decimal longitude"
                  placeholder="Longitude"
                  className="text-sm font-mono border border-[#E2E6EA] rounded-md px-3 py-2"
                />
              </div>
              {validDec ? (
                <div className="bg-[#F8F9FA] border border-[#E2E6EA] rounded-md p-3 font-mono text-xs text-slate-800 space-y-1 tabular-nums">
                  <div>{decimalToDMS(latNum, 'lat')}</div>
                  <div>{decimalToDMS(lngNum, 'lng')}</div>
                  <div className="text-[#0F4C5C]">Grid Locator: {toGridLocator(latNum, lngNum)}</div>
                </div>
              ) : (
                <p className="text-xs text-red-700">Enter valid decimal coordinates.</p>
              )}
            </div>

            <div className="space-y-3">
              <p className="text-xs font-medium text-slate-700">DMS → Decimal Degrees</p>
              <div className="grid grid-cols-4 gap-2">
                <input
                  type="number"
                  value={dmsDeg}
                  onChange={(e) => setDmsDeg(e.target.value)}
                  aria-label="Degrees"
                  placeholder="Deg"
                  className="text-sm font-mono border border-[#E2E6EA] rounded-md px-2.5 py-2"
                />
                <input
                  type="number"
                  value={dmsMin}
                  onChange={(e) => setDmsMin(e.target.value)}
                  aria-label="Minutes"
                  placeholder="Min"
                  className="text-sm font-mono border border-[#E2E6EA] rounded-md px-2.5 py-2"
                />
                <input
                  type="number"
                  step="0.01"
                  value={dmsSec}
                  onChange={(e) => setDmsSec(e.target.value)}
                  aria-label="Seconds"
                  placeholder="Sec"
                  className="text-sm font-mono border border-[#E2E6EA] rounded-md px-2.5 py-2"
                />
                <select
                  value={dmsHem}
                  onChange={(e) => setDmsHem(e.target.value as 'N' | 'S' | 'E' | 'W')}
                  aria-label="Hemisphere"
                  className="text-sm font-mono bg-white border border-[#E2E6EA] rounded-md px-2 py-2"
                >
                  <option value="N">N</option>
                  <option value="S">S</option>
                  <option value="E">E</option>
                  <option value="W">W</option>
                </select>
              </div>
              <div className="bg-[#F8F9FA] border border-[#E2E6EA] rounded-md p-3 font-mono text-xs text-slate-900 tabular-nums">
                Decimal Output: {dmsConverted}
              </div>
            </div>
          </div>

          <div className="bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-4">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Distance, Bearing &amp; Midpoint Calculator
            </h2>
            <p className="text-xs text-slate-600">
              Measure great-circle distance and initial compass bearing between any two saved map
              collection pins.
            </p>
            <div className="space-y-3">
              <div>
                <label htmlFor="pin-a" className="block text-xs font-medium text-slate-700 mb-1">
                  Origin Pin
                </label>
                <select
                  id="pin-a"
                  value={pinAId}
                  onChange={(e) => setPinAId(e.target.value)}
                  className="w-full text-sm bg-white border border-[#E2E6EA] rounded-md px-3 py-2"
                >
                  {pins.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title} ({p.lat.toFixed(3)}, {p.lng.toFixed(3)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="pin-b" className="block text-xs font-medium text-slate-700 mb-1">
                  Destination Pin
                </label>
                <select
                  id="pin-b"
                  value={pinBId}
                  onChange={(e) => setPinBId(e.target.value)}
                  className="w-full text-sm bg-white border border-[#E2E6EA] rounded-md px-3 py-2"
                >
                  {pins.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title} ({p.lat.toFixed(3)}, {p.lng.toFixed(3)})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {distResult && (
              <div className="grid grid-cols-2 gap-4 pt-3 border-t border-[#E2E6EA]">
                <div>
                  <p className="text-xs text-slate-500">Great-Circle Distance</p>
                  <p className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
                    {distResult.km} km
                  </p>
                  <p className="text-xs font-mono text-slate-500 tabular-nums">
                    {(distResult.km * 0.539957).toFixed(2)} nm
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Initial Bearing</p>
                  <p className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
                    {distResult.bearing}° {distResult.dir}
                  </p>
                  <p className="text-xs font-mono text-slate-500 tabular-nums">
                    Mid: {distResult.mid.lat}, {distResult.mid.lng}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4. OSINT PIVOTS */}
      {activeTab === 'pivots' && (
        <div className="space-y-5">
          <div className="bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-3">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Open-Source Pivot Generator
            </h2>
            <p className="text-xs text-slate-600 max-w-2xl">
              Enter a domain, IPv4 address, email address, or username to generate direct lookup
              links across public registries, certificate logs, archives, and exposure indexes.
            </p>
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                value={pivotInput}
                onChange={(e) => setPivotInput(e.target.value)}
                aria-label="OSINT pivot target"
                placeholder="e.g. example.org, 203.0.113.10, or harbor_watch"
                className="flex-1 text-sm font-mono border border-[#E2E6EA] rounded-lg px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
              />
              <div className="flex items-center gap-2 text-xs">
                {['example.org', '203.0.113.10', 'analyst_desk'].map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => setPivotInput(sample)}
                    className="text-[#0F4C5C] hover:underline font-mono whitespace-nowrap"
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </div>
            {pivotInput.trim() && (
              <p className="text-xs text-slate-500">
                Detected identifier type:{' '}
                <span className="font-semibold text-slate-900 capitalize">{pivotResult.type}</span>
              </p>
            )}
          </div>

          {pivotResult.links.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {pivotResult.links.map((item) => (
                <a
                  key={item.label}
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="bg-white border border-[#E2E6EA] hover:border-[#0F4C5C] rounded-lg p-4 transition-colors flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1">
                    <p className="text-[11px] font-medium text-slate-500">{item.category}</p>
                    <h3 className="text-sm font-semibold text-slate-900">{item.label}</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">{item.description}</p>
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-[#0F4C5C]">
                    Open lookup
                    <ExternalLink className="h-3.5 w-3.5" />
                  </span>
                </a>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 5. LINK GRAPH */}
      {activeTab === 'graph' && (
        <LinkGraphPanel
          caseId={activeCaseId}
          entities={entities}
          links={links}
          onAddEntity={onAddEntity}
          onDeleteEntity={onDeleteEntity}
          onAddLink={onAddLink}
          onDeleteLink={onDeleteLink}
        />
      )}

      {/* 6. STRUCTURED NOTE SYNTHESIS */}
      {activeTab === 'synthesis' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          <form
            onSubmit={(e) => void handleRunSynthesis(e)}
            className="bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-3"
          >
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Field Note &amp; Transcript Synthesis
            </h2>
            <p className="text-xs text-slate-600">
              Paste raw debrief notes, meeting logs, or multi-source excerpts to extract structured
              entities, timelines, contradictions, and verification gaps.
            </p>
            <select
              value={synthCaseId}
              onChange={(e) => setSynthCaseId(e.target.value)}
              aria-label="Target case context"
              className="w-full text-xs bg-white border border-[#E2E6EA] rounded-md px-3 py-2"
            >
              {cases.map((c) => (
                <option key={c.id} value={c.id}>
                  Context: {c.code} · {c.title}
                </option>
              ))}
            </select>
            <textarea
              rows={10}
              value={notesInput}
              onChange={(e) => setNotesInput(e.target.value)}
              aria-label="Raw field notes"
              placeholder="Paste observations, timestamps, and claims here..."
              className="w-full text-sm border border-[#E2E6EA] rounded-lg p-3 focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
            />
            {synthError && (
              <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-3 py-2">
                {synthError}
              </p>
            )}
            <button
              type="submit"
              disabled={synthLoading}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg bg-[#0F4C5C] hover:bg-[#0A3642] disabled:opacity-60 text-white text-sm font-medium"
            >
              {synthLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Analyzing Notes...
                </>
              ) : (
                'Analyze Notes'
              )}
            </button>
          </form>

          <div className="bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Structured Output
              </h2>
              {analysis && (
                <button
                  type="button"
                  onClick={() => {
                    onSaveAnalysisToCase(synthCaseId, analysis.executiveSummary);
                    onNotify('Added synthesis summary to case notes.');
                  }}
                  className="text-xs font-medium text-[#0F4C5C] hover:underline"
                >
                  Save to case notes
                </button>
              )}
            </div>
            {!analysis ? (
              <p className="text-sm text-slate-500">
                Run an analysis to generate an executive summary, entity list, timeline, and open
                verification questions.
              </p>
            ) : (
              <div className="space-y-4 text-xs">
                <AiDraftNotice compact isAiGeneratedFallback />
                <div>
                  <h3 className="font-semibold text-slate-900 mb-1">Executive Summary</h3>
                  <p className="text-slate-700 leading-relaxed">{analysis.executiveSummary}</p>
                </div>
                {analysis.keyEntities.length > 0 && (
                  <div>
                    <h3 className="font-semibold text-slate-900 mb-1">Key Entities</h3>
                    <ul className="space-y-1 text-slate-700">
                      {analysis.keyEntities.map((e, i) => (
                        <li key={i}>
                          <span className="font-medium text-slate-900">{e.name}</span> ({e.type}) —{' '}
                          {e.role}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {analysis.timeline.length > 0 && (
                  <div>
                    <h3 className="font-semibold text-slate-900 mb-1">Extracted Timeline</h3>
                    <ul className="space-y-1 text-slate-700">
                      {analysis.timeline.map((t, i) => (
                        <li key={i}>
                          <span className="font-mono text-[#0F4C5C]">{t.dateOrTime}:</span>{' '}
                          {t.event}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {analysis.contradictionsAndGaps.length > 0 && (
                  <div>
                    <h3 className="font-semibold text-slate-900 mb-1">Gaps &amp; Contradictions</h3>
                    <ul className="list-disc pl-4 space-y-1 text-slate-700">
                      {analysis.contradictionsAndGaps.map((g, i) => (
                        <li key={i}>{g}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {analysis.recommendedNextSteps.length > 0 && (
                  <div>
                    <h3 className="font-semibold text-slate-900 mb-1">Recommended Next Steps</h3>
                    <ul className="list-disc pl-4 space-y-1 text-slate-700">
                      {analysis.recommendedNextSteps.map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="pt-2 border-t border-[#E2E6EA] text-slate-600">
                  <span className="font-semibold text-slate-900">Admiralty Note:</span>{' '}
                  {analysis.suggestedAdmiraltyNotes}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
