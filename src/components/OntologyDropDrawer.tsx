import { useMemo, useState } from 'react';
import {
  Building2,
  CalendarClock,
  Crosshair,
  GripVertical,
  Link2,
  MapPin as MapPinIcon,
  Network,
  Plus,
  Trash2,
  Truck,
  User,
  X,
} from 'lucide-react';
import type { EntityLink, IntelEntity, MapPin } from '../types/intel';
import {
  ONTOLOGY_ARCHETYPES,
  ONTOLOGY_RELATIONSHIP_PRESETS,
  classifyEntityOntologyGroup,
  suggestOntologyRelationship,
  type OntologyArchetype,
  type OntologyCategoryGroup,
  type OntologyDragPayload,
  type SpatialOntologyEdge,
} from '../utils/geotemporalOntology';

interface OntologyDropDrawerProps {
  open: boolean;
  entities: IntelEntity[];
  links: EntityLink[];
  spatialEdges: SpatialOntologyEdge[];
  pins: MapPin[];
  cameraCenter: { lat: number; lng: number };
  sessionSandboxMode?: boolean;
  onClose: () => void;
  onDragStartPayload: (payload: OntologyDragPayload | null) => void;
  onPlaceAtCenter: (payload: OntologyDragPayload) => void;
  onLinkEntities: (
    fromEntityId: string,
    toEntityId: string,
    relationship: string
  ) => void;
  onDropArchetypeOnEntity: (
    payload: OntologyDragPayload,
    targetEntityId: string
  ) => void;
  onDeleteEntity?: (entityId: string) => void;
  onDeleteLink?: (linkId: string) => void;
  onFocusCoords: (lat: number, lng: number, zoom?: number) => void;
}

const GROUP_TABS: Array<{ id: 'all' | OntologyCategoryGroup; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'person', label: 'People' },
  { id: 'vehicle', label: 'Vehicles' },
  { id: 'facility', label: 'Facilities' },
  { id: 'event', label: 'Events' },
];

function GroupIcon({
  group,
  className = 'h-3.5 w-3.5',
}: {
  group: OntologyCategoryGroup;
  className?: string;
}) {
  if (group === 'person') return <User className={className} />;
  if (group === 'vehicle') return <Truck className={className} />;
  if (group === 'facility') return <Building2 className={className} />;
  return <CalendarClock className={className} />;
}

export function OntologyDropDrawer({
  open,
  entities,
  links,
  spatialEdges,
  pins,
  cameraCenter,
  sessionSandboxMode = false,
  onClose,
  onDragStartPayload,
  onPlaceAtCenter,
  onLinkEntities,
  onDropArchetypeOnEntity,
  onDeleteEntity,
  onDeleteLink,
  onFocusCoords,
}: OntologyDropDrawerProps) {
  const [groupFilter, setGroupFilter] = useState<'all' | OntologyCategoryGroup>('all');
  const [customTitle, setCustomTitle] = useState('');
  const [customNotes, setCustomNotes] = useState('');
  const [dragOverEntityId, setDragOverEntityId] = useState<string | null>(null);
  const [linkFromId, setLinkFromId] = useState('');
  const [linkToId, setLinkToId] = useState('');
  const [linkVerb, setLinkVerb] = useState<string>('OBSERVED_AT');
  const [activeTab, setActiveTab] = useState<'palette' | 'network'>('palette');

  const visibleArchetypes = useMemo(
    () =>
      groupFilter === 'all'
        ? ONTOLOGY_ARCHETYPES
        : ONTOLOGY_ARCHETYPES.filter((a) => a.group === groupFilter),
    [groupFilter]
  );

  if (!open) return null;

  const makePayloadFromArchetype = (arch: OntologyArchetype): OntologyDragPayload => ({
    kind: 'archetype',
    archetypeId: arch.id,
    label: customTitle.trim() || arch.label,
    group: arch.group,
    entityType: arch.entityType,
    pinCategory: arch.pinCategory,
    defaultRelation: arch.defaultRelation,
    notes: customNotes.trim() || arch.defaultNotes,
  });

  const makePayloadFromEntity = (ent: IntelEntity): OntologyDragPayload => {
    const group = classifyEntityOntologyGroup(ent);
    return {
      kind: 'existing-entity',
      entityId: ent.id,
      label: ent.name,
      group,
      entityType: ent.type,
      pinCategory:
        group === 'vehicle'
          ? 'Maritime'
          : group === 'facility'
            ? 'Facility'
            : group === 'person'
              ? 'Meeting Point'
              : 'Observation',
      defaultRelation: 'LINKED_TO',
      notes: ent.notes,
      lat: ent.lat,
      lng: ent.lng,
    };
  };

  const serializeDrag = (e: React.DragEvent, payload: OntologyDragPayload) => {
    const json = JSON.stringify(payload);
    e.dataTransfer.effectAllowed = 'copyMove';
    e.dataTransfer.setData('application/x-meridian-ontology', json);
    e.dataTransfer.setData('text/plain', json);
    onDragStartPayload(payload);
  };

  return (
    <aside
      aria-label="Drag-and-Drop Ontology Workbench"
      data-testid="ontology-workbench"
      className="pointer-events-auto absolute top-[4.15rem] right-3 z-30 w-[min(344px,92vw)] max-h-[calc(100%-10.25rem)] flex flex-col rounded-xl bg-[#0B1220]/96 border border-[#1E293B] shadow-2xl text-slate-100 overflow-hidden"
    >
      {/* Header */}
      <div className="px-3.5 py-2.5 border-b border-[#1E293B] flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <Network className="h-3.5 w-3.5 text-teal-400 shrink-0" />
            <h3 className="text-xs font-semibold text-white tracking-tight truncate">
              Ontology Integration
            </h3>
          </div>
          <p className="text-[10px] text-slate-400 mt-0.5 truncate">
            {sessionSandboxMode
              ? 'Session layer active · sign in as owner to commit'
              : 'Drag entities onto map coordinates or link onto nodes'}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close ontology workbench"
          className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 shrink-0"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Mode Switch */}
      <div className="px-3 pt-2 pb-1.5 border-b border-[#1E293B] flex items-center justify-between gap-2 shrink-0">
        <div className="inline-flex rounded-md bg-[#0F172A] border border-[#1E293B] p-0.5 text-[10px]">
          <button
            type="button"
            onClick={() => setActiveTab('palette')}
            className={`px-2 py-1 rounded font-medium whitespace-nowrap shrink-0 transition-colors ${
              activeTab === 'palette'
                ? 'bg-teal-700 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Entity Palette ({ONTOLOGY_ARCHETYPES.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('network')}
            className={`px-2 py-1 rounded font-medium whitespace-nowrap shrink-0 transition-colors ${
              activeTab === 'network'
                ? 'bg-teal-700 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Graph &amp; Links ({entities.length}/{links.length})
          </button>
        </div>
        <span className="font-mono text-[10px] text-slate-400 tabular-nums whitespace-nowrap">
          {spatialEdges.length} spatial
        </span>
      </div>

      {activeTab === 'palette' ? (
        <div className="flex-1 overflow-y-auto desk-scroll p-3 space-y-2.5 text-xs">
          {/* Custom Title Override */}
          <div className="space-y-1.5">
            <input
              type="text"
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              placeholder="Optional custom label before drag/drop..."
              aria-label="Custom ontology entity label"
              className="w-full px-2.5 py-1.5 rounded-md bg-[#0F172A] border border-[#1E293B] text-[11px] text-white placeholder:text-slate-500 focus:outline-none focus:border-teal-500"
            />
            <input
              type="text"
              value={customNotes}
              onChange={(e) => setCustomNotes(e.target.value)}
              placeholder="Optional context or evidence note..."
              aria-label="Custom ontology entity note"
              className="w-full px-2.5 py-1 rounded-md bg-[#0F172A] border border-[#1E293B] text-[10.5px] text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-teal-500"
            />
          </div>

          {/* Group Filter Tabs */}
          <div className="flex items-center gap-1 border-b border-[#1E293B] pb-1.5">
            {GROUP_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setGroupFilter(t.id)}
                className={`px-2 py-0.5 rounded text-[10px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                  groupFilter === t.id
                    ? 'bg-slate-800 text-teal-300 border border-teal-500/40'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Draggable Archetypes */}
          <div className="space-y-1.5">
            {visibleArchetypes.map((arch) => {
              const payload = makePayloadFromArchetype(arch);
              return (
                <div
                  key={arch.id}
                  draggable
                  data-testid={`ontology-drag-${arch.id}`}
                  onDragStart={(e) => serializeDrag(e, payload)}
                  onDragEnd={() => onDragStartPayload(null)}
                  className="group flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#0F172A] hover:bg-[#162238] border border-[#1E293B] cursor-grab active:cursor-grabbing transition-colors"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <GripVertical className="h-3.5 w-3.5 text-slate-500 group-hover:text-teal-400 shrink-0" />
                    <span
                      className="h-6 w-6 rounded-md flex items-center justify-center text-white shrink-0"
                      style={{ backgroundColor: arch.color }}
                    >
                      <GroupIcon group={arch.group} className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-white truncate">
                        {arch.label}
                      </p>
                      <p className="text-[10px] text-slate-400 truncate">
                        {arch.entityType} · {arch.subtitle}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onPlaceAtCenter(payload);
                      setCustomTitle('');
                      setCustomNotes('');
                    }}
                    title={`Place ${arch.label} at current map center`}
                    aria-label={`Place ${arch.label} at map center`}
                    className="px-2 py-1 rounded bg-slate-800 hover:bg-teal-700 text-[10px] font-medium text-slate-200 hover:text-white shrink-0 whitespace-nowrap inline-flex items-center gap-1 transition-colors"
                  >
                    <Crosshair className="h-2.5 w-2.5" />
                    <span>Drop</span>
                  </button>
                </div>
              );
            })}
          </div>

          <p className="text-[10px] text-slate-400 border-t border-[#1E293B] pt-2 leading-relaxed font-mono tabular-nums">
            Drag any Person, Vehicle, Facility, or Event card straight onto the 2D Map, Radar, or
            3D Globe to geolocate it at your cursor, or click Drop for {cameraCenter.lat.toFixed(2)}°,{' '}
            {cameraCenter.lng.toFixed(2)}°.
          </p>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto desk-scroll p-3 space-y-3 text-xs">
          {/* Quick Entity-to-Entity Connect Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!linkFromId || !linkToId || linkFromId === linkToId) return;
              onLinkEntities(linkFromId, linkToId, linkVerb);
            }}
            className="p-2.5 rounded-lg bg-[#0F172A] border border-[#1E293B] space-y-2"
          >
            <div className="flex items-center justify-between text-[10px] font-semibold text-slate-300">
              <span className="inline-flex items-center gap-1">
                <Link2 className="h-3 w-3 text-teal-400" />
                <span>Wire Relationship (or drag node onto node)</span>
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <select
                value={linkFromId}
                onChange={(e) => setLinkFromId(e.target.value)}
                aria-label="Ontology link source entity"
                className="px-2 py-1 rounded bg-[#0B1220] border border-[#1E293B] text-[10.5px] text-white"
              >
                <option value="">Source node...</option>
                {entities.map((ent) => (
                  <option key={ent.id} value={ent.id}>
                    {ent.name} ({ent.type})
                  </option>
                ))}
              </select>
              <select
                value={linkToId}
                onChange={(e) => setLinkToId(e.target.value)}
                aria-label="Ontology link target entity"
                className="px-2 py-1 rounded bg-[#0B1220] border border-[#1E293B] text-[10.5px] text-white"
              >
                <option value="">Target node...</option>
                {entities.map((ent) => (
                  <option key={ent.id} value={ent.id}>
                    {ent.name} ({ent.type})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-1.5">
              <select
                value={linkVerb}
                onChange={(e) => setLinkVerb(e.target.value)}
                aria-label="Ontology relationship predicate"
                className="flex-1 px-2 py-1 rounded bg-[#0B1220] border border-[#1E293B] text-[10.5px] font-mono text-teal-300"
              >
                {ONTOLOGY_RELATIONSHIP_PRESETS.map((rel) => (
                  <option key={rel} value={rel}>
                    {rel}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={!linkFromId || !linkToId || linkFromId === linkToId}
                className="px-2.5 py-1 rounded bg-teal-700 hover:bg-teal-600 disabled:opacity-40 text-white text-[10.5px] font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1"
              >
                <Plus className="h-3 w-3" />
                <span>Link</span>
              </button>
            </div>
          </form>

          {/* Drop-Enabled Entity Nodes */}
          <div className="space-y-1.5">
            <p className="text-[10px] font-semibold text-slate-400">
              Active Case Entities (Drag onto map or another node)
            </p>
            {entities.length === 0 ? (
              <p className="text-[11px] text-slate-500 py-3 text-center">
                No entities yet. Drag one from the Entity Palette onto the map.
              </p>
            ) : (
              entities.map((ent) => {
                const group = classifyEntityOntologyGroup(ent);
                const matchedPin = pins.find(
                  (p) =>
                    p.title.toLowerCase() === ent.name.toLowerCase() ||
                    p.title.toLowerCase().includes(ent.name.toLowerCase())
                );
                const lat = ent.lat ?? matchedPin?.lat;
                const lng = ent.lng ?? matchedPin?.lng;
                const hasGeo = typeof lat === 'number' && typeof lng === 'number';
                const payload = makePayloadFromEntity(ent);
                const isOver = dragOverEntityId === ent.id;

                return (
                  <div
                    key={ent.id}
                    draggable
                    data-testid={`ontology-node-${ent.id}`}
                    onDragStart={(e) => serializeDrag(e, payload)}
                    onDragEnd={() => {
                      setDragOverEntityId(null);
                      onDragStartPayload(null);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'link';
                      if (dragOverEntityId !== ent.id) setDragOverEntityId(ent.id);
                    }}
                    onDragLeave={() => {
                      if (dragOverEntityId === ent.id) setDragOverEntityId(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setDragOverEntityId(null);
                      const raw =
                        e.dataTransfer.getData('application/x-meridian-ontology') ||
                        e.dataTransfer.getData('text/plain');
                      if (!raw) return;
                      try {
                        const dropped = JSON.parse(raw) as OntologyDragPayload;
                        if (dropped.kind === 'existing-entity' && dropped.entityId) {
                          if (dropped.entityId === ent.id) return;
                          const verb = suggestOntologyRelationship(dropped.group, group);
                          onLinkEntities(dropped.entityId, ent.id, verb);
                        } else {
                          onDropArchetypeOnEntity(dropped, ent.id);
                        }
                      } catch {
                        // ignore invalid drag payload
                      }
                    }}
                    className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border transition-colors ${
                      isOver
                        ? 'bg-teal-950/80 border-teal-400'
                        : 'bg-[#0F172A] border-[#1E293B] hover:bg-[#162238]'
                    }`}
                  >
                    <div className="min-w-0 flex-1 flex items-center gap-2">
                      <GroupIcon group={group} className="h-3.5 w-3.5 text-teal-400 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold text-white truncate">
                          {ent.name}
                        </p>
                        <p className="text-[10px] text-slate-400 font-mono truncate tabular-nums">
                          {ent.type}
                          {hasGeo ? ` · ${lat.toFixed(2)}°, ${lng.toFixed(2)}°` : ' · Unpinned (drag to map)'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {hasGeo ? (
                        <button
                          type="button"
                          onClick={() => onFocusCoords(lat, lng, 8)}
                          title="Focus camera on entity"
                          aria-label={`Focus ${ent.name} on map`}
                          className="p-1 rounded bg-slate-800 hover:bg-teal-700 text-teal-300 hover:text-white"
                        >
                          <MapPinIcon className="h-3 w-3" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onPlaceAtCenter(payload)}
                          title="Geolocate entity at current map center"
                          aria-label={`Geolocate ${ent.name} at map center`}
                          className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-teal-700 text-[9.5px] text-slate-200"
                        >
                          Pin
                        </button>
                      )}
                      {onDeleteEntity && (
                        <button
                          type="button"
                          onClick={() => onDeleteEntity(ent.id)}
                          aria-label={`Remove entity ${ent.name}`}
                          className="p-1 rounded text-slate-500 hover:text-red-400"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Spatial Link Edges */}
          {links.length > 0 && (
            <div className="space-y-1.5 border-t border-[#1E293B] pt-2">
              <p className="text-[10px] font-semibold text-slate-400">
                Documented Relationships ({links.length})
              </p>
              {links.slice(0, 12).map((lnk) => {
                const from = entities.find((e) => e.id === lnk.fromId);
                const to = entities.find((e) => e.id === lnk.toId);
                const sp = spatialEdges.find((s) => s.linkId === lnk.id);
                return (
                  <div
                    key={lnk.id}
                    className="flex items-center justify-between gap-2 px-2 py-1.5 rounded bg-[#0F172A] border border-[#1E293B] text-[10.5px]"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (sp) {
                          onFocusCoords(
                            (sp.fromLat + sp.toLat) / 2,
                            (sp.fromLng + sp.toLng) / 2,
                            5
                          );
                        }
                      }}
                      className="text-left min-w-0 flex-1 truncate hover:text-teal-300"
                    >
                      <span className="font-medium text-white">{from?.name ?? 'Node'}</span>{' '}
                      <span className="font-mono text-teal-400">{lnk.relationship}</span>{' '}
                      <span className="font-medium text-white">{to?.name ?? 'Node'}</span>
                    </button>
                    {onDeleteLink && (
                      <button
                        type="button"
                        onClick={() => onDeleteLink(lnk.id)}
                        aria-label={`Delete relationship ${lnk.relationship}`}
                        className="p-0.5 text-slate-500 hover:text-red-400 shrink-0"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
