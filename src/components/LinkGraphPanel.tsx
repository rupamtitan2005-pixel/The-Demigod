import { useMemo, useState } from 'react';
import { Link2, Plus, Route, Trash2 } from 'lucide-react';
import type { EntityLink, EntityType, IntelEntity } from '../types/intel';
import { computeNetworkCentrality } from '../utils/analytics';
import { findShortestEntityPath } from '../utils/intelEngines';
import { AiAutofillBar } from './AiAutofillBar';

interface LinkGraphPanelProps {
  caseId: string;
  entities: IntelEntity[];
  links: EntityLink[];
  onAddEntity: (entity: Omit<IntelEntity, 'id'>) => void;
  onDeleteEntity: (entityId: string) => void;
  onAddLink: (link: Omit<EntityLink, 'id'>) => void;
  onDeleteLink: (linkId: string) => void;
}

const ENTITY_COLORS: Record<EntityType, string> = {
  Country: '#0E7490',
  Organization: '#0F4C5C',
  'Public Institution': '#0369A1',
  Company: '#4338CA',
  Person: '#BE123C',
  Event: '#B45309',
  Location: '#047857',
  Infrastructure: '#CA8A04',
  Document: '#475569',
  'Research Claim': '#9333EA',
  Source: '#0D9488',
  Vessel: '#1D4ED8',
  Domain: '#7C3AED',
};

const ENTITY_TYPES: EntityType[] = [
  'Country',
  'Organization',
  'Public Institution',
  'Company',
  'Person',
  'Event',
  'Location',
  'Infrastructure',
  'Document',
  'Research Claim',
  'Source',
  'Vessel',
  'Domain',
];

export function LinkGraphPanel({
  caseId,
  entities,
  links,
  onAddEntity,
  onDeleteEntity,
  onAddLink,
  onDeleteLink,
}: LinkGraphPanelProps) {
  const [selectedEntityId, setSelectedEntityId] = useState<string | null>(
    entities[0]?.id ?? null
  );
  const [selectedLinkId, setSelectedLinkId] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<string>('all');

  const [pathFromId, setPathFromId] = useState('');
  const [pathToId, setPathToId] = useState('');

  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<EntityType>('Organization');
  const [newNotes, setNewNotes] = useState('');

  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [relationship, setRelationship] = useState('');
  const [confidence, setConfidence] = useState<'Confirmed' | 'Assessed' | 'Possible'>('Assessed');
  const [linkSource, setLinkSource] = useState('');
  const [linkDate, setLinkDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [linkExplanation, setLinkExplanation] = useState('');

  const visibleEntities =
    typeFilter === 'all' ? entities : entities.filter((e) => e.type === typeFilter);
  const visibleIds = new Set(visibleEntities.map((e) => e.id));
  const visibleLinks = links.filter(
    (l) => visibleIds.has(l.fromId) && visibleIds.has(l.toId)
  );

  const selectedEntity = entities.find((e) => e.id === selectedEntityId) ?? null;
  const selectedLink = links.find((l) => l.id === selectedLinkId) ?? null;
  const networkMetrics = computeNetworkCentrality(entities, links);

  const shortestPathIds = useMemo(() => {
    if (!pathFromId || !pathToId || pathFromId === pathToId) return [];
    return findShortestEntityPath(pathFromId, pathToId, entities, links);
  }, [pathFromId, pathToId, entities, links]);

  const pathSet = new Set(shortestPathIds);

  const handleAddEntity = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    const angle = (entities.length * 1.15) % (Math.PI * 2);
    const radiusX = 215 + (entities.length % 2) * 35;
    const radiusY = 145 + (entities.length % 2) * 18;
    const x = Math.round(400 + Math.cos(angle) * radiusX);
    const y = Math.round(230 + Math.sin(angle) * radiusY);
    onAddEntity({
      caseId,
      name: trimmed,
      type: newType,
      notes: newNotes.trim() || 'Added to knowledge graph.',
      x: Math.max(105, Math.min(695, x)),
      y: Math.max(38, Math.min(422, y)),
    });
    setNewName('');
    setNewNotes('');
  };

  const handleAddLink = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fromId || !toId || fromId === toId || !relationship.trim()) return;
    onAddLink({
      caseId,
      fromId,
      toId,
      relationship: relationship.trim(),
      confidence,
      source: linkSource.trim() || 'Analyst link entry',
      date: linkDate || new Date().toISOString().slice(0, 10),
      explanation: linkExplanation.trim() || 'Documented relationship connecting two graph entities.',
    });
    setRelationship('');
    setLinkSource('');
    setLinkExplanation('');
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 bg-[#F8F9FA] border border-[#E2E6EA] rounded-lg p-3.5 text-xs">
        <div>
          <p className="text-slate-500">Knowledge Nodes / Edges</p>
          <p className="font-mono text-base font-semibold text-slate-900 tabular-nums">
            {networkMetrics.nodeCount} / {networkMetrics.edgeCount}
          </p>
        </div>
        <div>
          <p className="text-slate-500">Link Density</p>
          <p className="font-mono text-base font-semibold text-[#0F4C5C] tabular-nums">
            {networkMetrics.densityPct}%
          </p>
        </div>
        <div>
          <p className="text-slate-500">Isolated Entities</p>
          <p className="font-mono text-base font-semibold text-slate-900 tabular-nums">
            {networkMetrics.isolatedCount}
          </p>
        </div>
        <div className="min-w-0">
          <p className="text-slate-500">Primary Hub Entity</p>
          <p className="font-semibold text-slate-900 truncate">
            {networkMetrics.topHubs[0]
              ? `${networkMetrics.topHubs[0].name} (${networkMetrics.topHubs[0].degree} links)`
              : 'None yet'}
          </p>
        </div>
      </div>

      {/* Type filter + Path explorer */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setTypeFilter('all')}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
              typeFilter === 'all'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            All ({entities.length})
          </button>
          {ENTITY_TYPES.map((t) => {
            const count = entities.filter((e) => e.type === t).length;
            if (count === 0) return null;
            return (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  typeFilter === t
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t} ({count})
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 bg-white border border-[#E2E6EA] rounded-lg px-2.5 py-1.5 text-xs">
          <Route className="h-3.5 w-3.5 text-[#0F4C5C] shrink-0" />
          <span className="text-slate-500 font-medium">Path:</span>
          <select
            value={pathFromId}
            onChange={(e) => setPathFromId(e.target.value)}
            aria-label="Path start entity"
            className="text-xs bg-slate-50 border border-[#E2E6EA] rounded px-1.5 py-1 max-w-[130px]"
          >
            <option value="">Start...</option>
            {entities.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
          <span className="text-slate-400">→</span>
          <select
            value={pathToId}
            onChange={(e) => setPathToId(e.target.value)}
            aria-label="Path target entity"
            className="text-xs bg-slate-50 border border-[#E2E6EA] rounded px-1.5 py-1 max-w-[130px]"
          >
            <option value="">End...</option>
            {entities.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
          {pathFromId && pathToId && (
            <span className="font-mono text-[11px] text-[#0F4C5C]">
              {shortestPathIds.length > 0 ? `${shortestPathIds.length - 1} hop(s)` : 'No path'}
            </span>
          )}
        </div>
      </div>

      {shortestPathIds.length > 1 && (
        <div className="px-4 py-2.5 rounded-lg bg-[#0F4C5C]/8 border border-[#0F4C5C]/25 text-xs text-[#0A3642] flex flex-wrap items-center gap-1.5">
          <span className="font-semibold">Shortest Connection:</span>
          {shortestPathIds.map((id, idx) => {
            const ent = entities.find((e) => e.id === id);
            return (
              <span key={id} className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedEntityId(id)}
                  className="font-medium underline"
                >
                  {ent?.name ?? id}
                </button>
                {idx < shortestPathIds.length - 1 && <span>→</span>}
              </span>
            );
          })}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Interactive SVG Network Diagram */}
        <div className="xl:col-span-2 bg-white border border-[#E2E6EA] rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E2E6EA] flex items-center justify-between text-xs text-slate-500">
            <span className="font-medium text-slate-900">
              Expanded Knowledge Graph (click any node or edge to inspect evidence)
            </span>
            <span className="font-mono tabular-nums">
              {visibleEntities.length} nodes · {visibleLinks.length} links
            </span>
          </div>
          {visibleEntities.length === 0 ? (
            <div className="h-[380px] flex items-center justify-center text-sm text-slate-500">
              Add entities using the panel to map documented relationships.
            </div>
          ) : (
            <div className="overflow-x-auto bg-[#F9FAFB]">
              <svg
                viewBox="0 0 800 460"
                className="w-full min-w-[620px] h-[440px] block"
                role="img"
                aria-label="Entity relationship knowledge graph"
              >
                {/* Links */}
                {visibleLinks.map((lnk) => {
                  const from = visibleEntities.find((e) => e.id === lnk.fromId);
                  const to = visibleEntities.find((e) => e.id === lnk.toId);
                  if (!from || !to) return null;
                  const mx = (from.x + to.x) / 2;
                  const my = (from.y + to.y) / 2;
                  const isOnPath =
                    pathSet.has(from.id) &&
                    pathSet.has(to.id) &&
                    Math.abs(shortestPathIds.indexOf(from.id) - shortestPathIds.indexOf(to.id)) === 1;
                  const isHighlighted =
                    isOnPath ||
                    selectedLinkId === lnk.id ||
                    selectedEntityId === from.id ||
                    selectedEntityId === to.id;

                  return (
                    <g
                      key={lnk.id}
                      onClick={() => {
                        setSelectedLinkId(lnk.id);
                        setSelectedEntityId(null);
                      }}
                      className="cursor-pointer"
                    >
                      <line
                        x1={from.x}
                        y1={from.y}
                        x2={to.x}
                        y2={to.y}
                        stroke={isOnPath ? '#B45309' : isHighlighted ? '#0F4C5C' : '#CBD5E1'}
                        strokeWidth={isOnPath ? 3 : isHighlighted ? 2.2 : 1.4}
                        strokeDasharray={lnk.confidence === 'Possible' ? '5 4' : undefined}
                      />
                      <rect
                        x={mx - 52}
                        y={my - 9}
                        width={104}
                        height={18}
                        rx={4}
                        fill={selectedLinkId === lnk.id ? '#0F4C5C' : '#FFFFFF'}
                        stroke={selectedLinkId === lnk.id ? '#0F4C5C' : '#E2E6EA'}
                      />
                      <text
                        x={mx}
                        y={my + 3.5}
                        textAnchor="middle"
                        fontSize="10"
                        fill={
                          selectedLinkId === lnk.id
                            ? '#FFFFFF'
                            : isHighlighted
                            ? '#0F4C5C'
                            : '#475569'
                        }
                        fontFamily="DM Sans, sans-serif"
                      >
                        {lnk.relationship.length > 16
                          ? lnk.relationship.slice(0, 15) + '…'
                          : lnk.relationship}
                      </text>
                    </g>
                  );
                })}

                {/* Nodes */}
                {visibleEntities.map((ent) => {
                  const isSelected = ent.id === selectedEntityId;
                  const isOnPath = pathSet.has(ent.id);
                  const color = ENTITY_COLORS[ent.type] ?? '#475569';
                  return (
                    <g
                      key={ent.id}
                      transform={`translate(${ent.x}, ${ent.y})`}
                      onClick={() => {
                        setSelectedEntityId(ent.id);
                        setSelectedLinkId(null);
                      }}
                      className="cursor-pointer"
                    >
                      <rect
                        x={-98}
                        y={-23}
                        width={196}
                        height={46}
                        rx={8}
                        fill="#FFFFFF"
                        stroke={isOnPath ? '#B45309' : isSelected ? color : '#CBD5E1'}
                        strokeWidth={isOnPath || isSelected ? 2.5 : 1.2}
                      />
                      <circle cx={-82} cy={0} r={5} fill={color} />
                      <text
                        x={-70}
                        y={-2}
                        fontSize="11.5"
                        fontWeight="600"
                        fill="#0F172A"
                        fontFamily="Plus Jakarta Sans, sans-serif"
                      >
                        {ent.name.length > 24 ? ent.name.slice(0, 23) + '…' : ent.name}
                      </text>
                      <text
                        x={-70}
                        y={13}
                        fontSize="9.5"
                        fill="#64748B"
                        fontFamily="DM Sans, sans-serif"
                      >
                        {ent.type}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </div>

        {/* Side Inspector & Forms */}
        <div className="space-y-4">
          {selectedLink && (
            <div className="bg-white border border-[#0F4C5C]/40 rounded-lg p-4 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-mono text-[10px] uppercase tracking-wide text-[#0F4C5C] font-semibold">
                    Relationship Record
                  </p>
                  <h3 className="text-sm font-semibold text-slate-900">
                    {entities.find((e) => e.id === selectedLink.fromId)?.name ?? 'Node'} —{' '}
                    {selectedLink.relationship} →{' '}
                    {entities.find((e) => e.id === selectedLink.toId)?.name ?? 'Node'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onDeleteLink(selectedLink.id);
                    setSelectedLinkId(null);
                  }}
                  aria-label="Delete selected relationship"
                  className="p-1 text-slate-400 hover:text-red-600 rounded"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <div className="text-xs space-y-1 text-slate-700">
                <p>
                  <span className="font-semibold">Confidence:</span> {selectedLink.confidence}
                </p>
                <p>
                  <span className="font-semibold">Source:</span>{' '}
                  {selectedLink.source || 'Case link record (add source when linking)'}
                </p>
                <p>
                  <span className="font-semibold">Date:</span>{' '}
                  <span className="font-mono">{selectedLink.date || 'Undated'}</span>
                </p>
                <p>
                  <span className="font-semibold">Explanation:</span>{' '}
                  {selectedLink.explanation || 'No written justification recorded yet.'}
                </p>
              </div>
            </div>
          )}

          {selectedEntity && (
            <div className="bg-white border border-[#E2E6EA] rounded-lg p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">{selectedEntity.name}</h3>
                  <p className="text-xs text-slate-500">{selectedEntity.type}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onDeleteEntity(selectedEntity.id);
                    setSelectedEntityId(null);
                  }}
                  aria-label={`Delete entity ${selectedEntity.name}`}
                  className="p-1 text-slate-400 hover:text-red-600 rounded"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">{selectedEntity.notes}</p>
              <div className="pt-2 border-t border-[#E2E6EA] space-y-1.5">
                <p className="text-[11px] font-medium text-slate-500">Connections (click to inspect)</p>
                {links
                  .filter((l) => l.fromId === selectedEntity.id || l.toId === selectedEntity.id)
                  .map((l) => {
                    const otherId = l.fromId === selectedEntity.id ? l.toId : l.fromId;
                    const other = entities.find((e) => e.id === otherId);
                    return (
                      <div
                        key={l.id}
                        className="flex items-center justify-between gap-2 text-xs text-slate-700"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedLinkId(l.id);
                            setSelectedEntityId(null);
                          }}
                          className="truncate text-left hover:text-[#0F4C5C] hover:underline"
                        >
                          {l.relationship} · {other?.name ?? 'Unknown'} ({l.confidence})
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteLink(l.id)}
                          aria-label={`Remove link ${l.relationship}`}
                          className="text-slate-400 hover:text-red-600 shrink-0"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    );
                  })}
                {links.filter(
                  (l) => l.fromId === selectedEntity.id || l.toId === selectedEntity.id
                ).length === 0 && (
                  <p className="text-xs text-slate-400">No linked entities yet.</p>
                )}
              </div>
            </div>
          )}

          {/* Add Entity */}
          <form
            onSubmit={handleAddEntity}
            className="bg-white border border-[#E2E6EA] rounded-lg p-4 space-y-2.5"
          >
            <h3 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
              <Plus className="h-3.5 w-3.5 text-[#0F4C5C]" />
              Add Knowledge Graph Node
            </h3>
            <AiAutofillBar
              kind="entity"
              placeholder="Describe node (e.g. Port of Rotterdam Authority)..."
              seedPrompt={newName}
              onFill={(f) => {
                if (typeof f.name === 'string') setNewName(f.name);
                if (typeof f.type === 'string' && ENTITY_TYPES.includes(f.type as EntityType)) {
                  setNewType(f.type as EntityType);
                }
                if (typeof f.notes === 'string') setNewNotes(f.notes);
              }}
            />
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Country, company, institution, claim, or source"
              aria-label="Entity name"
              className="w-full text-xs border border-[#E2E6EA] rounded-md px-2.5 py-2"
            />
            <select
              value={newType}
              onChange={(e) => setNewType(e.target.value as EntityType)}
              aria-label="Entity type"
              className="w-full text-xs bg-white border border-[#E2E6EA] rounded-md px-2.5 py-2"
            >
              {ENTITY_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={newNotes}
              onChange={(e) => setNewNotes(e.target.value)}
              placeholder="Short context note"
              aria-label="Entity context note"
              className="w-full text-xs border border-[#E2E6EA] rounded-md px-2.5 py-2"
            />
            <button
              type="submit"
              className="w-full py-2 rounded-md bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-medium"
            >
              Add Entity
            </button>
          </form>

          {/* Add Relationship with source, date, confidence, explanation */}
          <form
            onSubmit={handleAddLink}
            className="bg-white border border-[#E2E6EA] rounded-lg p-4 space-y-2.5"
          >
            <h3 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
              <Link2 className="h-3.5 w-3.5 text-[#0F4C5C]" />
              Connect Entities (Evidence-Linked)
            </h3>
            <AiAutofillBar
              kind="link"
              placeholder="Describe connection (e.g. regulates cold-chain inspection slots)..."
              seedPrompt={relationship}
              context={`${entities.find((e) => e.id === fromId)?.name ?? 'Source'} -> ${
                entities.find((e) => e.id === toId)?.name ?? 'Target'
              }`}
              onFill={(f) => {
                if (typeof f.relationship === 'string') setRelationship(f.relationship);
                if (f.confidence === 'Confirmed' || f.confidence === 'Assessed' || f.confidence === 'Possible') {
                  setConfidence(f.confidence);
                }
                if (typeof f.source === 'string') setLinkSource(f.source);
                if (typeof f.explanation === 'string') setLinkExplanation(f.explanation);
              }}
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={fromId}
                onChange={(e) => setFromId(e.target.value)}
                aria-label="Source entity"
                className="text-xs bg-white border border-[#E2E6EA] rounded-md px-2 py-2"
              >
                <option value="">From...</option>
                {entities.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
              <select
                value={toId}
                onChange={(e) => setToId(e.target.value)}
                aria-label="Target entity"
                className="text-xs bg-white border border-[#E2E6EA] rounded-md px-2 py-2"
              >
                <option value="">To...</option>
                {entities.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={relationship}
                onChange={(e) => setRelationship(e.target.value)}
                placeholder="Relationship (e.g. supplies)"
                aria-label="Relationship label"
                className="text-xs border border-[#E2E6EA] rounded-md px-2.5 py-2"
              />
              <select
                value={confidence}
                onChange={(e) =>
                  setConfidence(e.target.value as 'Confirmed' | 'Assessed' | 'Possible')
                }
                aria-label="Link confidence"
                className="text-xs bg-white border border-[#E2E6EA] rounded-md px-2 py-2"
              >
                <option value="Confirmed">Confirmed</option>
                <option value="Assessed">Assessed</option>
                <option value="Possible">Possible</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={linkSource}
                onChange={(e) => setLinkSource(e.target.value)}
                placeholder="Source citation"
                aria-label="Relationship source"
                className="text-xs border border-[#E2E6EA] rounded-md px-2.5 py-2"
              />
              <input
                type="date"
                value={linkDate}
                onChange={(e) => setLinkDate(e.target.value)}
                aria-label="Relationship date"
                className="text-xs font-mono border border-[#E2E6EA] rounded-md px-2 py-2"
              />
            </div>
            <input
              type="text"
              value={linkExplanation}
              onChange={(e) => setLinkExplanation(e.target.value)}
              placeholder="Explanation of how these entities connect..."
              aria-label="Relationship explanation"
              className="w-full text-xs border border-[#E2E6EA] rounded-md px-2.5 py-2"
            />
            <button
              type="submit"
              className="w-full py-2 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium"
            >
              Add Evidence-Linked Edge
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
