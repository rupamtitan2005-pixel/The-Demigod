import { useState } from 'react';
import { Link2, Plus, Trash2 } from 'lucide-react';
import type { EntityLink, EntityType, IntelEntity } from '../types/intel';
import { computeNetworkCentrality } from '../utils/analytics';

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
  Person: '#BE123C',
  Organization: '#0F4C5C',
  Vessel: '#1D4ED8',
  Location: '#047857',
  Domain: '#7C3AED',
  Event: '#B45309',
  Country: '#0E7490',
  Document: '#475569',
};

const ENTITY_TYPES: EntityType[] = [
  'Country',
  'Organization',
  'Person',
  'Vessel',
  'Location',
  'Domain',
  'Event',
  'Document',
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
  const [typeFilter, setTypeFilter] = useState<string>('all');

  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<EntityType>('Organization');
  const [newNotes, setNewNotes] = useState('');

  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [relationship, setRelationship] = useState('');
  const [confidence, setConfidence] = useState<'Confirmed' | 'Assessed' | 'Possible'>('Assessed');

  const visibleEntities =
    typeFilter === 'all' ? entities : entities.filter((e) => e.type === typeFilter);
  const visibleIds = new Set(visibleEntities.map((e) => e.id));
  const visibleLinks = links.filter(
    (l) => visibleIds.has(l.fromId) && visibleIds.has(l.toId)
  );

  const selectedEntity = entities.find((e) => e.id === selectedEntityId) ?? null;
  const networkMetrics = computeNetworkCentrality(entities, links);

  const handleAddEntity = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    const angle = (entities.length * 1.1) % (Math.PI * 2);
    const x = Math.round(390 + Math.cos(angle) * 210);
    const y = Math.round(230 + Math.sin(angle) * 140);
    onAddEntity({
      caseId,
      name: trimmed,
      type: newType,
      notes: newNotes.trim() || 'Added to case link chart.',
      x,
      y,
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
    });
    setRelationship('');
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 bg-[#F8F9FA] border border-[#E2E6EA] rounded-lg p-3.5 text-xs">
        <div>
          <p className="text-slate-500">Network Nodes / Edges</p>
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

      <div className="flex flex-wrap items-center justify-between gap-3">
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
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Interactive SVG Network Diagram */}
        <div className="xl:col-span-2 bg-white border border-[#E2E6EA] rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E2E6EA] flex items-center justify-between text-xs text-slate-500">
            <span className="font-medium text-slate-900">Entity Relationship Graph</span>
            <span className="font-mono tabular-nums">
              {visibleEntities.length} nodes · {visibleLinks.length} links
            </span>
          </div>
          {visibleEntities.length === 0 ? (
            <div className="h-[380px] flex items-center justify-center text-sm text-slate-500">
              Add entities using the panel to map relationships.
            </div>
          ) : (
            <div className="overflow-x-auto bg-[#F9FAFB]">
              <svg
                viewBox="0 0 800 460"
                className="w-full min-w-[620px] h-[420px] block"
                role="img"
                aria-label="Entity relationship link graph"
              >
                {/* Links */}
                {visibleLinks.map((lnk) => {
                  const from = visibleEntities.find((e) => e.id === lnk.fromId);
                  const to = visibleEntities.find((e) => e.id === lnk.toId);
                  if (!from || !to) return null;
                  const mx = (from.x + to.x) / 2;
                  const my = (from.y + to.y) / 2;
                  const isHighlighted =
                    selectedEntityId === from.id || selectedEntityId === to.id;

                  return (
                    <g key={lnk.id}>
                      <line
                        x1={from.x}
                        y1={from.y}
                        x2={to.x}
                        y2={to.y}
                        stroke={isHighlighted ? '#0F4C5C' : '#CBD5E1'}
                        strokeWidth={isHighlighted ? 2.2 : 1.4}
                        strokeDasharray={lnk.confidence === 'Possible' ? '5 4' : undefined}
                      />
                      <rect
                        x={mx - 48}
                        y={my - 9}
                        width={96}
                        height={18}
                        rx={4}
                        fill="#FFFFFF"
                        stroke="#E2E6EA"
                      />
                      <text
                        x={mx}
                        y={my + 3.5}
                        textAnchor="middle"
                        fontSize="10"
                        fill={isHighlighted ? '#0F4C5C' : '#475569'}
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
                  const color = ENTITY_COLORS[ent.type];
                  return (
                    <g
                      key={ent.id}
                      transform={`translate(${ent.x}, ${ent.y})`}
                      onClick={() => setSelectedEntityId(ent.id)}
                      className="cursor-pointer"
                    >
                      <rect
                        x={-98}
                        y={-23}
                        width={196}
                        height={46}
                        rx={8}
                        fill="#FFFFFF"
                        stroke={isSelected ? color : '#CBD5E1'}
                        strokeWidth={isSelected ? 2.5 : 1.2}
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
                <p className="text-[11px] font-medium text-slate-500">Connections</p>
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
                        <span className="truncate">
                          {l.relationship} · {other?.name ?? 'Unknown'} ({l.confidence})
                        </span>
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
              Add Entity Node
            </h3>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Name, vessel, domain, or event"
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

          {/* Add Relationship */}
          <form
            onSubmit={handleAddLink}
            className="bg-white border border-[#E2E6EA] rounded-lg p-4 space-y-2.5"
          >
            <h3 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
              <Link2 className="h-3.5 w-3.5 text-[#0F4C5C]" />
              Connect Entities
            </h3>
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
                placeholder="Relationship (e.g. owns)"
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
            <button
              type="submit"
              className="w-full py-2 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium"
            >
              Add Link
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
