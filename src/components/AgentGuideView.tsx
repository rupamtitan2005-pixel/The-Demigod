import { useRef, useState } from 'react';
import { ArrowRight, CheckCircle2, Circle, Download, Lock, ShieldCheck, Upload } from 'lucide-react';
import type { LabTab, NavSection, OsintTab, WorkspaceState } from '../types/intel';
import {
  buildSignedReleaseManifest,
  decryptWorkspaceBackup,
  encryptWorkspaceBackup,
} from '../utils/crypto';
import { downloadTextFile } from '../utils/storage';
import { nowIstDate } from '../utils/time';
import { DonutArcGauge, SectionMasthead } from './ExecutiveGraphics';

export type WorkspaceAccessRole = 'Lead Analyst' | 'Analyst' | 'Viewer';

interface AgentGuideViewProps {
  completedSteps: string[];
  workspaceState?: WorkspaceState;
  accessRole?: WorkspaceAccessRole;
  onChangeAccessRole?: (role: WorkspaceAccessRole) => void;
  onToggleStep: (stepId: string) => void;
  onNavigate: (section: NavSection, opts?: { osintTab?: OsintTab; labTab?: LabTab }) => void;
  onExportBackup: () => void;
  onImportBackup: (rawJson: string) => void;
  onResetWorkspace: () => void;
  onNotify?: (msg: string) => void;
}

const GUIDE_STEPS: Array<{
  id: string;
  title: string;
  summary: string;
  details: string;
  section: NavSection;
  tab?: OsintTab;
  actionLabel: string;
}> = [
  {
    id: 'guide-1',
    title: '01. Establish a Case Dossier',
    summary: 'Every collection item—satellite pins, sources, news clips, and notes—rolls up into a numbered case.',
    details:
      'Use New Case in the top bar to assign a region, priority, and executive summary. Export Markdown or JSON packages at any time to share offline briefs with partner teams.',
    section: 'cases',
    actionLabel: 'Open Cases',
  },
  {
    id: 'guide-2',
    title: '02. Collect Satellite Imagery & Google Earth Layers',
    summary: 'Switch between Hybrid, Satellite, Terrain, and 3D 45° views, export KML, or inspect sites in Google Earth.',
    details:
      'Search locations with autocomplete, enable Drop Pin to capture exact Lat/Lng + DMS + Grid references from the imagery, add radius AOIs or corridor overlays, and export KML for Google Earth 3D terrain.',
    section: 'maps',
    actionLabel: 'Open GEOINT Laboratory',
  },
  {
    id: 'guide-3',
    title: '03. Run Live News Sweeps',
    summary: 'Gather verifiable open-source reporting with clickable citations directly attached.',
    details:
      'Combine a specific keyword with a geographic region and analytical lens (e.g., Maritime & Logistics). Review cited links before saving the dispatch to your case timeline.',
    section: 'news',
    actionLabel: 'Open Live News',
  },
  {
    id: 'guide-4',
    title: '04. Grade Human Sources & Run Technical OSINT',
    summary: 'Separate source reliability (A–F) from individual report credibility (1–6).',
    details:
      'Use the NATO Admiralty Matrix for every HUMINT debrief, inspect raw email headers locally for SPF/DKIM/DMARC verdicts and IP hops, and map key relationships in the Knowledge Graph.',
    section: 'osint',
    tab: 'admiralty',
    actionLabel: 'Open OSINT Centre',
  },
  {
    id: 'guide-5',
    title: '05. Publish Reports & Archive Citations',
    summary: 'Turn validated dossiers, maps, and evidence grades into clean deliverable publications.',
    details:
      'Open Report Studio to generate executive briefs and export to PDF/Print, Word (.doc), Markdown, CSV, GeoJSON, and Zotero-ready BibTeX citations.',
    section: 'reports',
    actionLabel: 'Open Report Studio',
  },
];

export function AgentGuideView({
  completedSteps,
  workspaceState,
  accessRole = 'Lead Analyst',
  onChangeAccessRole,
  onToggleStep,
  onNavigate,
  onExportBackup,
  onImportBackup,
  onResetWorkspace,
  onNotify,
}: AgentGuideViewProps) {
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const encInputRef = useRef<HTMLInputElement | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [cryptoBusy, setCryptoBusy] = useState(false);
  const [cryptoMsg, setCryptoMsg] = useState<string | null>(null);
  const [manifestDigest, setManifestDigest] = useState<string | null>(null);

  const handleEncryptedExport = async () => {
    if (!workspaceState) return;
    if (passphrase.trim().length < 6) {
      setCryptoMsg('Enter a passphrase of at least 6 characters to encrypt the backup.');
      return;
    }
    setCryptoBusy(true);
    setCryptoMsg(null);
    try {
      const envelope = await encryptWorkspaceBackup(JSON.stringify(workspaceState), passphrase);
      const stamp = nowIstDate();
      downloadTextFile(
        `meridian-backup-${stamp}.meridian.enc`,
        JSON.stringify(envelope, null, 2),
        'application/json;charset=utf-8'
      );
      setCryptoMsg(`Encrypted backup exported (AES-256-GCM, SHA-256: ${envelope.checksumSha256.slice(0, 12)}…).`);
      onNotify?.('Exported AES-256-GCM encrypted workspace backup.');
    } catch (err) {
      setCryptoMsg(err instanceof Error ? err.message : 'Encryption failed.');
    } finally {
      setCryptoBusy(false);
    }
  };

  const handleEncryptedRestore = async (fileText: string) => {
    if (passphrase.trim().length < 6) {
      setCryptoMsg('Enter the backup passphrase above before restoring an encrypted archive.');
      return;
    }
    setCryptoBusy(true);
    setCryptoMsg(null);
    try {
      const plaintext = await decryptWorkspaceBackup(fileText, passphrase);
      onImportBackup(plaintext);
      setCryptoMsg('Decrypted and verified integrity checksum. Workspace restored.');
    } catch (err) {
      setCryptoMsg(err instanceof Error ? err.message : 'Decryption failed.');
    } finally {
      setCryptoBusy(false);
    }
  };

  const handleExportManifest = async () => {
    if (!workspaceState) return;
    setCryptoBusy(true);
    try {
      const manifest = await buildSignedReleaseManifest(workspaceState);
      setManifestDigest(manifest.bundleDigest);
      downloadTextFile(
        `meridian-release-manifest-${manifest.releaseVersion}.json`,
        JSON.stringify(manifest, null, 2),
        'application/json;charset=utf-8'
      );
      onNotify?.('Generated SHA-256 integrity manifest.');
    } finally {
      setCryptoBusy(false);
    }
  };
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-8">
      <SectionMasthead
        kicker="Operations · Analyst Onboarding & Cryptographic Integrity"
        title="New Agent Orientation & Field Guide"
        description="Standard operating workflow, evidence verification discipline, and encrypted backup/integrity verification tools for Meridian Desk analysts."
        graphic={
          <div className="w-full rounded-lg bg-[#08101C] border border-[#1E2E44] p-3.5 flex items-center justify-center">
            <DonutArcGauge
              value={completedSteps.length}
              max={GUIDE_STEPS.length}
              label="Orientation Progress"
              sublabel={`${GUIDE_STEPS.length - completedSteps.length} steps remaining`}
              strokeColor="#5EEAD4"
              dark
            />
          </div>
        }
      />

      <div className="divide-y divide-[#E2E6EA] bg-white border border-[#E2E6EA] rounded-lg overflow-hidden">
        {GUIDE_STEPS.map((step) => {
          const done = completedSteps.includes(step.id);
          return (
            <div key={step.id} className="p-5 sm:p-6 flex items-start gap-4">
              <button
                type="button"
                onClick={() => onToggleStep(step.id)}
                aria-label={done ? `Mark ${step.title} incomplete` : `Mark ${step.title} complete`}
                className="mt-0.5 text-[#0F4C5C] shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C5C] rounded-full"
              >
                {done ? (
                  <CheckCircle2 className="h-5 w-5" />
                ) : (
                  <Circle className="h-5 w-5 text-slate-300 hover:text-[#0F4C5C]" />
                )}
              </button>
              <div className="flex-1 space-y-1.5 min-w-0">
                <h2
                  className={`font-display text-base font-semibold ${
                    done ? 'text-slate-500 line-through' : 'text-slate-900'
                  }`}
                >
                  {step.title}
                </h2>
                <p className="text-sm font-medium text-slate-700">{step.summary}</p>
                <p className="text-xs text-slate-600 leading-relaxed">{step.details}</p>
                <div className="pt-1.5">
                  <button
                    type="button"
                    onClick={() => onNavigate(step.section, step.tab ? { osintTab: step.tab } : undefined)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#0F4C5C] hover:underline"
                  >
                    {step.actionLabel}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Concise Analytical Discipline Notes */}
      <section className="bg-white border border-[#E2E6EA] rounded-lg p-6 space-y-3">
        <h2 className="font-display text-sm font-semibold text-slate-900">
          Operational &amp; Research Standards
        </h2>
        <ul className="space-y-2 text-xs text-slate-600 leading-relaxed list-disc pl-4">
          <li>
            Always distinguish between <strong className="text-slate-900">raw observation</strong>,{' '}
            <strong className="text-slate-900">source claim</strong>, and{' '}
            <strong className="text-slate-900">analyst assessment</strong> in case notes.
          </li>
          <li>
            Use two independent sources or direct imagery verification before upgrading a HUMINT
            report to credibility grade 1 (Confirmed).
          </li>
          <li>
            Keep email header analysis and sensitive drafts local—the Header Forensics and Geo &amp;
            Bearing tools run entirely in your browser.
          </li>
        </ul>
        <div className="pt-3 border-t border-[#E2E6EA] flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-500">
            Workspace changes are saved automatically in this browser. Back up your personal data anytime.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onExportBackup}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#E2E6EA] bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
            >
              <Download className="h-3.5 w-3.5" />
              Export Backup (.json)
            </button>
            <button
              type="button"
              onClick={() => backupInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#E2E6EA] bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
            >
              <Upload className="h-3.5 w-3.5" />
              Restore Backup
            </button>
            <input
              ref={backupInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              aria-label="Restore workspace backup JSON"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const reader = new FileReader();
                reader.onload = () => {
                  if (typeof reader.result === 'string') {
                    onImportBackup(reader.result);
                  }
                };
                reader.readAsText(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={onResetWorkspace}
              className="text-xs font-medium text-slate-600 hover:text-red-700 underline whitespace-nowrap ml-1"
            >
              Reset sample workspace
            </button>
          </div>
        </div>
      </section>

      {/* Phase 4: Encrypted Backups, Integrity Manifest & Access Controls */}
      <section className="bg-white border border-[#E2E6EA] rounded-lg p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="font-display text-sm font-semibold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#0F4C5C]" />
              Security, Encrypted Backups &amp; Access Controls
            </h2>
            <p className="text-xs text-slate-600">
              Protect workspace exports with AES-256-GCM encryption (PBKDF2-SHA256), generate
              SHA-256 release integrity manifests, and enforce local access role checks.
            </p>
          </div>
          {onChangeAccessRole && (
            <label className="flex items-center gap-2 text-xs text-slate-600 shrink-0">
              <span className="font-medium">Access Role</span>
              <select
                value={accessRole}
                onChange={(e) => onChangeAccessRole(e.target.value as WorkspaceAccessRole)}
                aria-label="Workspace access role"
                className="text-xs font-medium text-slate-900 bg-[#F8F9FA] border border-[#E2E6EA] rounded-md px-2.5 py-1.5"
              >
                <option value="Lead Analyst">Lead Analyst (Full Access)</option>
                <option value="Analyst">Analyst (Read &amp; Edit)</option>
                <option value="Viewer">Viewer (Read-Only Guard)</option>
              </select>
            </label>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center pt-2 border-t border-[#E2E6EA]">
          <div className="md:col-span-5 relative">
            <Lock className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder="Backup passphrase (min 6 chars)..."
              aria-label="Encrypted backup passphrase"
              className="w-full pl-8 pr-3 py-2 text-xs bg-[#F8F9FA] border border-[#E2E6EA] rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
            />
          </div>
          <div className="md:col-span-7 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={cryptoBusy || !workspaceState}
              onClick={handleEncryptedExport}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-[#0B1220] hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-medium whitespace-nowrap"
            >
              <Lock className="h-3.5 w-3.5 text-[#6FD0DF]" />
              Export Encrypted (.enc)
            </button>
            <button
              type="button"
              disabled={cryptoBusy}
              onClick={() => encInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-[#E2E6EA] bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" />
              Restore Encrypted
            </button>
            <input
              ref={encInputRef}
              type="file"
              accept=".enc,.json,application/json"
              className="hidden"
              aria-label="Restore encrypted Meridian backup"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const reader = new FileReader();
                reader.onload = () => {
                  if (typeof reader.result === 'string') {
                    void handleEncryptedRestore(reader.result);
                  }
                };
                reader.readAsText(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              disabled={cryptoBusy || !workspaceState}
              onClick={handleExportManifest}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-[#0F4C5C]/30 bg-[#0F4C5C]/5 hover:bg-[#0F4C5C]/10 text-xs font-medium text-[#0F4C5C] whitespace-nowrap"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              SHA-256 Manifest
            </button>
          </div>
        </div>

        {(cryptoMsg || manifestDigest) && (
          <div className="p-3 rounded-md bg-[#F8F9FA] border border-[#E2E6EA] text-xs font-mono text-slate-700 break-all">
            {cryptoMsg || `Bundle SHA-256: ${manifestDigest}`}
          </div>
        )}
      </section>
    </div>
  );
}
