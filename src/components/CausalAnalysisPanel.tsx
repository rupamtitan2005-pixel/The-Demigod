import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  GitFork,
  Link2,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  AiProvenanceMetadata,
  CausalEdge,
  CausalNode,
  CausalNodeRole,
  ConfidenceRating,
  NormalizedEvidenceItem,
} from '../types/intel';
import { analyzeCausalChain } from '../utils/analysisEngine';
import { createAiDraftMeta, runInvestigationAssistAi } from '../utils/ai';
import { AiDraftNotice } from './AiDraftNotice';

interface CausalAnalysisPanelProps {
  intelligenceQuestion: string;
  scopeNote: string;
  nodes: CausalNode[];
  edges: CausalEdge[];
  evidencePool: NormalizedEvidenceItem[];
  onChange: (nextNodes: CausalNode[], nextEdges: CausalEdge[]) => void;
  onSyncToKnowledgeGraph?: (nodes: CausalNode[], edges: CausalEdge[]) => void;
  onNotify: (msg: string) => void;
}

const NODE_ROLES: CausalNodeRole[] = ['Driver', 'Mechanism', 'Condition', 'Confounder', 'Outcome'];

const ROLE_STYLES: Record<CausalNodeRole, { fill: string; stroke: string; badge: string }> = {
  Driver: { fill: '#EFF6FF', stroke: '#1D4ED8', badge: 'bg-blue-50 text-blue-800 border-blue-200' },
  Mechanism: { fill: '#F0FDFA', stroke: '#0F4C5C', badge: 'bg-teal-50 text-[#0F4C5C] border-teal-200' },
  Condition: { fill: '#F8FAFC', stroke: '#475569', badge: 'bg-slate-100 text-slate-800 border-slate-300' },
  Confounder: { fill: '#FFFBEB', stroke: '#B45309', badge: 'bg-amber-50 text-amber-800 border-amber-200' },
  Outcome: { fill: '#FEF2F2', stroke: '#B91C1C', badge: 'bg-red-50 text-red-800 border-red-200' },
};

function computeNodePositions(nodes: CausalNode[]): Map<string, { x: number; y: number }> {
  const columns: Record<CausalNodeRole, number> = {
    Driver: 120,
    Confounder: 120,
    Mechanism: 385,
    Condition: 650,
    Outcome: 915,
  };
  const roleCounters: Record<CausalNodeRole, number> = {
    Driver: 0,
    Confounder: 0,
    Mechanism: 0,
    Condition: 0,
    Outcome: 0,
  };

  const positions = new Map<string, { x: number; y: number }>();
  for (const n of nodes) {
    if (typeof n.x === 'number' && typeof n.y === 'number') {
      positions.set(n.id, { x: n.x, y: n.y });
      continue;
    }
    const idx = roleCounters[n.role];
    roleCounters[n.role] += 1;
    const baseY = n.role === 'Confounder' ? 245 : 85;
    positions.set(n.id, {
      x: columns[n.role],
      y: baseY + idx * 92,
    });
  }
  return positions;
}

function wrapCausalLabel(label: string): [string, string] {
  const clean = label.trim();
  if (clean.length <= 25) return [clean, ''];
  const cut = clean.lastIndexOf(' ', 25);
  const splitIdx = cut > 10 ? cut : 24;
  const line1 = clean.slice(0, splitIdx).trim();
  const rest = clean.slice(splitIdx).trim();
  const line2 = rest.length > 26 ? `${rest.slice(0, 25)}…` : rest;
  return [line1, line2];
}

export function CausalAnalysisPanel({
  intelligenceQuestion,
  scopeNote,
  nodes,
  edges,
  evidencePool,
  onChange,
  onSyncToKnowledgeGraph,
  onNotify,
}: CausalAnalysisPanelProps) {
  const [selectedNodeId, setSelectedNodeId] = useState<string>(nodes[0]?.id ?? '');
  const [nodeLabel, setNodeLabel] = useState('');
  const [nodeRole, setNodeRole] = useState<CausalNodeRole>('Driver');
  const [nodeDomain, setNodeDomain] = useState('Logistics');
  const [nodeConfidence, setNodeConfidence] = useState<ConfidenceRating>('Moderate');

  const [fromNodeId, setFromNodeId] = useState(nodes[0]?.id ?? '');
  const [toNodeId, setToNodeId] = useState(nodes[1]?.id ?? '');
  const [edgePolarity, setEdgePolarity] = useState<'+' | '-'>('+');
  const [edgeStrength, setEdgeStrength] = useState<CausalEdge['strength']>('Direct');
  const [edgeMechanism, setEdgeMechanism] = useState('');
  const [edgeLag, setEdgeLag] = useState('');
  const [edgeEvidenceId, setEdgeEvidenceId] = useState('');
  const [edgeAssumed, setEdgeAssumed] = useState(false);

  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiDraftMeta, setAiDraftMeta] = useState<AiProvenanceMetadata | undefined>(undefined);

  const report = useMemo(() => analyzeCausalChain(nodes, edges), [nodes, edges]);
  const positions = useMemo(() => computeNodePositions(nodes), [nodes]);
  const evidenceById = useMemo(
    () => new Map(evidencePool.map((e) => [e.id, e])),
    [evidencePool]
  );

  const handleAddNode = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = nodeLabel.trim();
    if (!clean) return;
    const nextNode: CausalNode = {
      id: `cn-${Date.now()}`,
      label: clean,
      role: nodeRole,
      domain: nodeDomain.trim() || 'General',
      evidenceIds: [],
      confidence: nodeConfidence,
    };
    const nextNodes = [...nodes, nextNode];
    onChange(nextNodes, edges);
    setSelectedNodeId(nextNode.id);
    if (!fromNodeId) setFromNodeId(nextNode.id);
    setToNodeId(nextNode.id);
    setNodeLabel('');
    onNotify(`Added ${nodeRole} node "${clean}" to causal graph.`);
  };

  const handleDeleteNode = (id: string) => {
    const nextNodes = nodes.filter((n) => n.id !== id);
    const nextEdges = edges.filter((e) => e.fromNodeId !== id && e.toNodeId !== id);
    onChange(nextNodes, nextEdges);
    if (selectedNodeId === id) setSelectedNodeId(nextNodes[0]?.id ?? '');
  };

  const handleAddEdge = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fromNodeId || !toNodeId || fromNodeId === toNodeId || !edgeMechanism.trim()) return;
    const nextEdge: CausalEdge = {
      id: `ce-${Date.now()}`,
      fromNodeId,
      toNodeId,
      polarity: edgePolarity,
      strength: edgeStrength,
      mechanism: edgeMechanism.trim(),
      lagHorizon: edgeLag.trim() || undefined,
      evidenceIds: edgeEvidenceId ? [edgeEvidenceId] : [],
      isAssumed: edgeAssumed || !edgeEvidenceId,
    };
    onChange(nodes, [...edges, nextEdge]);
    setEdgeMechanism('');
    setEdgeLag('');
    setEdgeEvidenceId('');
    setEdgeAssumed(false);
    onNotify('Added causal link.');
  };

  const handleDeleteEdge = (id: string) => {
    onChange(
      nodes,
      edges.filter((e) => e.id !== id)
    );
  };

  const handleAiSuggestCausal = async () => {
    if (!intelligenceQuestion.trim()) {
      setAiError('Define an Intelligence Question first so causal modeling stays scoped.');
      return;
    }
    setAiLoading(true);
    setAiError(null);
    try {
      const evidenceSummary = evidencePool
        .slice(0, 12)
        .map((e) => `[${e.id}] (${e.classification}, ${e.reliability}${e.credibility}) ${e.title}: ${e.summary}`)
        .join('\n');
      const res = await runInvestigationAssistAi({
        mode: 'causal',
        intelligenceQuestion,
        scopeNote,
        evidenceSummary,
      });

      const rawNodes = Array.isArray(res.result.nodes) ? res.result.nodes : [];
      const rawEdges = Array.isArray(res.result.edges) ? res.result.edges : [];
      const keyToId = new Map<string, string>();

      const validRoles = new Set<CausalNodeRole>(NODE_ROLES);
      const createdNodes: CausalNode[] = rawNodes.slice(0, 8).map((rn, idx) => {
        const obj = (rn && typeof rn === 'object' ? rn : {}) as Record<string, unknown>;
        const id = `cn-ai-${Date.now()}-${idx}`;
        const key = String(obj.tempKey || `k${idx}`);
        keyToId.set(key, id);
        const rawRole = String(obj.role || 'Mechanism') as CausalNodeRole;
        const role: CausalNodeRole = validRoles.has(rawRole) ? rawRole : 'Mechanism';
        const rawConf = String(obj.confidence || 'Moderate');
        const confidence: ConfidenceRating =
          rawConf === 'High' || rawConf === 'Low' ? rawConf : 'Moderate';
        return {
          id,
          label: String(obj.label || `Factor ${idx + 1}`).slice(0, 80),
          role,
          domain: String(obj.domain || 'Strategic'),
          evidenceIds: [],
          confidence,
        };
      });

      const validEvidenceIds = new Set(evidencePool.map((e) => e.id));
      const createdEdges: CausalEdge[] = [];
      rawEdges.slice(0, 12).forEach((re, idx) => {
        const obj = (re && typeof re === 'object' ? re : {}) as Record<string, unknown>;
        const fId = keyToId.get(String(obj.fromKey || ''));
        const tId = keyToId.get(String(obj.toKey || ''));
        if (!fId || !tId || fId === tId) return;
        const evIds = Array.isArray(obj.evidenceIds)
          ? obj.evidenceIds.map(String).filter((id) => validEvidenceIds.has(id))
          : [];
        createdEdges.push({
          id: `ce-ai-${Date.now()}-${idx}`,
          fromNodeId: fId,
          toNodeId: tId,
          polarity: obj.polarity === '-' ? '-' : '+',
          strength:
            obj.strength === 'Indirect' || obj.strength === 'Moderating'
              ? obj.strength
              : 'Direct',
          mechanism: String(obj.mechanism || 'Inferred causal transmission'),
          lagHorizon: typeof obj.lagHorizon === 'string' ? obj.lagHorizon : undefined,
          evidenceIds: evIds,
          isAssumed: Boolean(obj.isAssumed) || evIds.length === 0,
        });
      });

      if (createdNodes.length > 0) {
        onChange([...nodes, ...createdNodes], [...edges, ...createdEdges]);
        setAiDraftMeta(createAiDraftMeta(res.generatedAt, res.aiModel));
        onNotify(`Added ${createdNodes.length} AI-drafted causal nodes (pending human review).`);
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to draft causal model.');
    } finally {
      setAiLoading(false);
    }
  };

  const svgHeight = Math.max(320, nodes.length * 46 + 140);

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-[#E2E6EA] bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-[#0F172A]">
              Causal Inference &amp; Mechanism Model
            </h3>
            <p className="text-xs text-[#475569] mt-0.5">
              Map Drivers, Mechanisms, Conditions, Confounders, and Outcomes. Solid arrows carry linked evidence; dashed amber arrows are ungrounded structural assumptions.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleAiSuggestCausal()}
              disabled={aiLoading}
              className="inline-flex items-center gap-1.5 rounded border border-[#0F4C5C]/30 bg-[#0F4C5C]/5 px-3 py-1.5 text-xs font-semibold text-[#0F4C5C] hover:bg-[#0F4C5C]/10 disabled:opacity-60"
            >
              {aiLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              Draft Causal Graph (AI)
            </button>
            {onSyncToKnowledgeGraph && nodes.length > 0 && (
              <button
                type="button"
                onClick={() => onSyncToKnowledgeGraph(nodes, edges)}
                className="inline-flex items-center gap-1.5 rounded bg-[#0F4C5C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A47]"
              >
                <GitFork className="h-3.5 w-3.5" />
                Sync to Knowledge Graph
              </button>
            )}
          </div>
        </div>

        <AiDraftNotice
          meta={aiDraftMeta}
          onAcceptReview={() =>
            setAiDraftMeta((prev) =>
              prev ? { ...prev, reviewStatus: 'Reviewed & Accepted', reviewedBy: 'Analyst' } : prev
            )
          }
          onRejectDraft={() => setAiDraftMeta((prev) => (prev ? { ...prev, reviewStatus: 'Rejected' } : prev))}
        />

        {aiError && (
          <div className="mt-2 rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
            {aiError}
          </div>
        )}

        {/* Structural Diagnostics Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-3">
          <div className="rounded border border-[#E2E6EA] bg-[#F8FAFC] p-2.5">
            <div className="text-[11px] text-[#64748B]">Nodes / Links</div>
            <div className="font-mono text-sm font-semibold text-[#0F172A] tabular-nums mt-0.5">
              {report.nodeCount} / {report.edgeCount}
            </div>
          </div>
          <div className="rounded border border-[#E2E6EA] bg-[#F8FAFC] p-2.5">
            <div className="text-[11px] text-[#64748B]">Confounders Modeled</div>
            <div className="font-mono text-sm font-semibold text-[#0F172A] tabular-nums mt-0.5">
              {report.confounderNodeIds.length}
            </div>
          </div>
          <div className="rounded border border-[#E2E6EA] bg-[#F8FAFC] p-2.5">
            <div className="text-[11px] text-[#64748B]">Ungrounded / Assumed Links</div>
            <div className="font-mono text-sm font-semibold text-amber-800 tabular-nums mt-0.5">
              {report.ungroundedEdgeIds.length}
            </div>
          </div>
          <div className="rounded border border-[#E2E6EA] bg-[#F8FAFC] p-2.5">
            <div className="text-[11px] text-[#64748B]">Feedback Topology</div>
            <div className="font-mono text-sm font-semibold text-[#0F172A] mt-0.5">
              {report.hasCycle ? 'Reinforcing Loop' : 'Acyclic DAG'}
            </div>
          </div>
        </div>

        {/* SVG Causal Graph Canvas */}
        <div className="mt-4 overflow-x-auto rounded border border-[#E2E6EA] bg-[#FAFBFC]">
          {nodes.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#64748B]">
              No causal nodes defined yet. Add a Driver, Mechanism, Confounder, and Outcome below or run AI Draft Assist.
            </div>
          ) : (
            <svg viewBox={`0 0 1050 ${svgHeight}`} className="w-full min-w-[740px] h-auto select-none">
              <defs>
                <marker id="causal-arrow-solid" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#0F4C5C" />
                </marker>
                <marker id="causal-arrow-assumed" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#B45309" />
                </marker>
              </defs>

              {edges.map((edge) => {
                const p1 = positions.get(edge.fromNodeId);
                const p2 = positions.get(edge.toNodeId);
                if (!p1 || !p2) return null;
                const ungrounded = edge.isAssumed || edge.evidenceIds.length === 0;
                const x1 = p1.x + 100;
                const y1 = p1.y;
                const x2 = p2.x - 100;
                const y2 = p2.y;
                const midX = (x1 + x2) / 2;
                const midY = (y1 + y2) / 2 - 10;
                const pathD =
                  Math.abs(x2 - x1) < 20
                    ? `M ${p1.x} ${p1.y + 33} Q ${p1.x + 56} ${(p1.y + p2.y) / 2} ${p2.x} ${p2.y - 33}`
                    : `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`;

                return (
                  <g key={edge.id}>
                    <path
                      d={pathD}
                      fill="none"
                      stroke={ungrounded ? '#B45309' : '#0F4C5C'}
                      strokeWidth={edge.strength === 'Direct' ? 2 : 1.5}
                      strokeDasharray={ungrounded ? '5 4' : undefined}
                      markerEnd={ungrounded ? 'url(#causal-arrow-assumed)' : 'url(#causal-arrow-solid)'}
                    />
                    <rect
                      x={midX - 18}
                      y={midY - 9}
                      width="36"
                      height="18"
                      rx="4"
                      fill="#FFFFFF"
                      stroke={ungrounded ? '#F59E0B' : '#CBD5E1'}
                    />
                    <text
                      x={midX}
                      y={midY + 3.5}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="700"
                      fill={edge.polarity === '-' ? '#B91C1C' : '#0F4C5C'}
                    >
                      {edge.polarity} {ungrounded ? '?' : `${edge.evidenceIds.length}ev`}
                    </text>
                  </g>
                );
              })}

              {nodes.map((node) => {
                const pos = positions.get(node.id);
                if (!pos) return null;
                const st = ROLE_STYLES[node.role];
                const isSelected = node.id === selectedNodeId;
                const [line1, line2] = wrapCausalLabel(node.label);
                return (
                  <g
                    key={node.id}
                    transform={`translate(${pos.x - 100}, ${pos.y - 33})`}
                    onClick={() => setSelectedNodeId(node.id)}
                    className="cursor-pointer"
                  >
                    <title>{node.label}</title>
                    <rect
                      width="200"
                      height="66"
                      rx="6"
                      fill={st.fill}
                      stroke={st.stroke}
                      strokeWidth={isSelected ? 2.5 : 1.25}
                    />
                    <text x="10" y="17" fontSize="9.5" fontWeight="700" fill={st.stroke}>
                      {node.role.toUpperCase()} · {node.confidence}
                    </text>
                    <text x="10" y="36" fontSize="11" fontWeight="600" fill="#0F172A">
                      {line1}
                    </text>
                    {line2 && (
                      <text x="10" y="51" fontSize="11" fontWeight="600" fill="#0F172A">
                        {line2}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          )}
        </div>

        {/* Chain Findings */}
        {report.findings.length > 0 && (
          <div className="mt-3 space-y-1">
            {report.findings.map((f, idx) => (
              <div key={idx} className="flex items-start gap-2 text-xs text-[#334155]">
                <AlertTriangle className="h-3.5 w-3.5 text-[#0F4C5C] shrink-0 mt-0.5" />
                <span>{f}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add Node + Add Causal Edge */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form onSubmit={handleAddNode} className="rounded-lg border border-[#E2E6EA] bg-white p-4 space-y-3">
          <h4 className="font-display text-xs font-semibold uppercase tracking-wide text-[#0F172A]">
            Add Causal Variable
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-medium text-[#475569] mb-1">
                Factor / Variable Label
              </label>
              <input
                type="text"
                value={nodeLabel}
                onChange={(e) => setNodeLabel(e.target.value)}
                placeholder="e.g., Holiday Customs Shift Reduction"
                className="w-full rounded border border-[#CBD5E1] px-2.5 py-1.5 text-xs text-[#0F172A]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#475569] mb-1">Causal Role</label>
              <select
                value={nodeRole}
                onChange={(e) => setNodeRole(e.target.value as CausalNodeRole)}
                className="w-full rounded border border-[#CBD5E1] px-2.5 py-1.5 text-xs text-[#0F172A] bg-white"
              >
                {NODE_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#475569] mb-1">Domain</label>
              <input
                type="text"
                value={nodeDomain}
                onChange={(e) => setNodeDomain(e.target.value)}
                className="w-full rounded border border-[#CBD5E1] px-2.5 py-1.5 text-xs text-[#0F172A]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#475569] mb-1">Confidence</label>
              <select
                value={nodeConfidence}
                onChange={(e) => setNodeConfidence(e.target.value as ConfidenceRating)}
                className="w-full rounded border border-[#CBD5E1] px-2.5 py-1.5 text-xs text-[#0F172A] bg-white"
              >
                <option value="High">High</option>
                <option value="Moderate">Moderate</option>
                <option value="Low">Low</option>
              </select>
            </div>
            <div className="flex items-end">
              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-1.5 rounded bg-[#0F4C5C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A47]"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Node
              </button>
            </div>
          </div>

          {nodes.length > 0 && (
            <div className="pt-2 border-t border-[#E2E6EA] space-y-1.5 max-h-44 overflow-y-auto">
              {nodes.map((n) => (
                <div
                  key={n.id}
                  className="flex items-center justify-between gap-2 rounded border border-[#E2E6EA] px-2.5 py-1.5 text-xs"
                >
                  <div className="min-w-0 truncate">
                    <span className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold mr-2 ${ROLE_STYLES[n.role].badge}`}>
                      {n.role}
                    </span>
                    <span className="font-medium text-[#0F172A]">{n.label}</span>
                  </div>
                  <button
                    type="button"
                    aria-label={`Delete causal node ${n.label}`}
                    onClick={() => handleDeleteNode(n.id)}
                    className="text-slate-400 hover:text-red-700 shrink-0"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </form>

        <form onSubmit={handleAddEdge} className="rounded-lg border border-[#E2E6EA] bg-white p-4 space-y-3">
          <h4 className="font-display text-xs font-semibold uppercase tracking-wide text-[#0F172A]">
            Connect Causal Link &amp; Ground in Evidence
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-medium text-[#475569] mb-1">Cause (From)</label>
              <select
                value={fromNodeId}
                onChange={(e) => setFromNodeId(e.target.value)}
                className="w-full rounded border border-[#CBD5E1] px-2.5 py-1.5 text-xs bg-white"
              >
                <option value="">Select source node…</option>
                {nodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    [{n.role}] {n.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#475569] mb-1">Effect (To)</label>
              <select
                value={toNodeId}
                onChange={(e) => setToNodeId(e.target.value)}
                className="w-full rounded border border-[#CBD5E1] px-2.5 py-1.5 text-xs bg-white"
              >
                <option value="">Select target node…</option>
                {nodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    [{n.role}] {n.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#475569] mb-1">Polarity &amp; Strength</label>
              <div className="flex gap-2">
                <select
                  value={edgePolarity}
                  onChange={(e) => setEdgePolarity(e.target.value as '+' | '-')}
                  className="w-1/2 rounded border border-[#CBD5E1] px-2 py-1.5 text-xs bg-white"
                >
                  <option value="+">+ Amplifies</option>
                  <option value="-">- Dampens</option>
                </select>
                <select
                  value={edgeStrength}
                  onChange={(e) => setEdgeStrength(e.target.value as CausalEdge['strength'])}
                  className="w-1/2 rounded border border-[#CBD5E1] px-2 py-1.5 text-xs bg-white"
                >
                  <option value="Direct">Direct</option>
                  <option value="Indirect">Indirect</option>
                  <option value="Moderating">Moderating</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#475569] mb-1">Lag Horizon</label>
              <input
                type="text"
                value={edgeLag}
                onChange={(e) => setEdgeLag(e.target.value)}
                placeholder="e.g., 12–24h"
                className="w-full rounded border border-[#CBD5E1] px-2.5 py-1.5 text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-medium text-[#475569] mb-1">
                Transmission Mechanism
              </label>
              <input
                type="text"
                value={edgeMechanism}
                onChange={(e) => setEdgeMechanism(e.target.value)}
                placeholder="How does the cause transmit to the effect?"
                className="w-full rounded border border-[#CBD5E1] px-2.5 py-1.5 text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-medium text-[#475569] mb-1">
                Attach Grounding Evidence (optional — ungrounded links flag as assumed)
              </label>
              <select
                value={edgeEvidenceId}
                onChange={(e) => setEdgeEvidenceId(e.target.value)}
                className="w-full rounded border border-[#CBD5E1] px-2.5 py-1.5 text-xs bg-white"
              >
                <option value="">No evidence attached (Assumed structural link)</option>
                {evidencePool.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    [{ev.reliability}{ev.credibility} · {ev.originModule}] {ev.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2 flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs text-[#475569]">
                <input
                  type="checkbox"
                  checked={edgeAssumed}
                  onChange={(e) => setEdgeAssumed(e.target.checked)}
                />
                Mark explicitly as Assumed Link
              </label>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded bg-[#0F4C5C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A47]"
              >
                <Link2 className="h-3.5 w-3.5" />
                Connect Link
              </button>
            </div>
          </div>

          {edges.length > 0 && (
            <div className="pt-2 border-t border-[#E2E6EA] space-y-1.5 max-h-44 overflow-y-auto">
              {edges.map((ed) => {
                const f = nodes.find((n) => n.id === ed.fromNodeId)?.label ?? ed.fromNodeId;
                const t = nodes.find((n) => n.id === ed.toNodeId)?.label ?? ed.toNodeId;
                const groundedNames = ed.evidenceIds
                  .map((id) => evidenceById.get(id)?.title || id)
                  .join(', ');
                return (
                  <div
                    key={ed.id}
                    className="flex items-start justify-between gap-2 rounded border border-[#E2E6EA] px-2.5 py-1.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[#0F172A]">
                        {f} <span className="font-mono text-[#0F4C5C]">({ed.polarity} {ed.strength})</span> → {t}
                      </div>
                      <div className="text-[11px] text-[#475569]">{ed.mechanism}</div>
                      <div className="text-[10.5px] mt-0.5 text-[#64748B]">
                        {groundedNames
                          ? `Grounded in: ${groundedNames}`
                          : 'Unverified / Assumed causal bridge'}
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove causal edge ${f} to ${t}`}
                      onClick={() => handleDeleteEdge(ed.id)}
                      className="text-slate-400 hover:text-red-700 shrink-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
