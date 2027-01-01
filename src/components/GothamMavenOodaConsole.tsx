import { useState } from 'react';
import { Activity, Cpu, Eye, Radio, ShieldAlert, Zap, X } from 'lucide-react';
import type { RealTimeAsset } from './MapWorkspace';
import type { SensorTaskOrder } from '../utils/gothamTaskingEngine';

interface GothamMavenOodaConsoleProps {
  open: boolean;
  onClose: () => void;
  assets: RealTimeAsset[];
  taskingOrders: SensorTaskOrder[];
  onFlyToAsset: (asset: RealTimeAsset) => void;
  onNotify?: (msg: string) => void;
}

export function GothamMavenOodaConsole({
  open,
  onClose,
  assets,
  taskingOrders,
  onFlyToAsset,
  onNotify,
}: GothamMavenOodaConsoleProps) {
  const [activeTab, setActiveTab] = useState<'maven' | 'ooda' | 'gods_view'>('maven');
  const [oodaPhase, setOodaPhase] = useState<'observe' | 'orient' | 'decide' | 'act'>('orient');
  const [mavenConfidenceThresh, setMavenConfidenceThresh] = useState(85);

  if (!open) return null;

  const highConfidenceAssets = assets.filter((a) => (a.confidenceScore ?? 90) >= mavenConfidenceThresh);

  return (
    <div
      role="dialog"
      aria-label="Maven & OODA Defense Intelligence Console"
      className="absolute top-14 left-1/2 -translate-x-1/2 z-40 w-[min(720px,94vw)] rounded-xl bg-[#060C18]/96 border border-cyan-500/50 shadow-2xl p-4 text-slate-100 text-xs backdrop-blur-md space-y-3"
    >
      <div className="flex items-center justify-between border-b border-slate-800 pb-2">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded bg-cyan-950 border border-cyan-500/40 text-cyan-300">
            <Cpu className="h-4 w-4" />
          </div>
          <div>
            <div className="font-mono font-bold text-[13px] text-cyan-200 uppercase tracking-wider">
              Project Maven & OODA Loop Command Center
            </div>
            <div className="text-[10px] text-slate-400">
              Algorithmic Computer Vision, Autonomous Sensor Tasking & OODA Decision Engine
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800"
          aria-label="Close Maven OODA console"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-1 bg-[#0A1324] p-1 rounded-lg border border-slate-800">
        <button
          type="button"
          onClick={() => setActiveTab('maven')}
          className={`flex-1 py-1.5 px-3 rounded font-mono font-semibold text-[11px] transition-colors flex items-center justify-center gap-1.5 ${
            activeTab === 'maven' ? 'bg-cyan-700 text-white shadow' : 'text-slate-400 hover:text-white'
          }`}
        >
          <Radio className="h-3.5 w-3.5" />
          <span>Project Maven AI Vision</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('ooda')}
          className={`flex-1 py-1.5 px-3 rounded font-mono font-semibold text-[11px] transition-colors flex items-center justify-center gap-1.5 ${
            activeTab === 'ooda' ? 'bg-amber-700 text-white shadow' : 'text-slate-400 hover:text-white'
          }`}
        >
          <Zap className="h-3.5 w-3.5" />
          <span>OODA Decision Loop</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('gods_view')}
          className={`flex-1 py-1.5 px-3 rounded font-mono font-semibold text-[11px] transition-colors flex items-center justify-center gap-1.5 ${
            activeTab === 'gods_view' ? 'bg-teal-700 text-white shadow' : 'text-slate-400 hover:text-white'
          }`}
        >
          <Eye className="h-3.5 w-3.5" />
          <span>God's Strategic View</span>
        </button>
      </div>

      {/* Tab Content */}
      <div className="max-h-[380px] overflow-y-auto space-y-3 pr-1">
        {activeTab === 'maven' && (
          <div className="space-y-3">
            <div className="rounded-lg bg-[#0A1324] border border-slate-800 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono text-cyan-300 font-semibold">Maven Algorithmic Target Classifier</span>
                <span className="text-[10px] text-slate-400 font-mono">CV Model: YOLO-V8-DEFENSE // Live Streams</span>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-slate-400 text-[10px]">Min Confidence Threshold:</span>
                <input
                  type="range"
                  min="50"
                  max="98"
                  value={mavenConfidenceThresh}
                  onChange={(e) => setMavenConfidenceThresh(Number(e.target.value))}
                  className="flex-1 accent-cyan-400"
                />
                <span className="font-mono font-bold text-cyan-200">{mavenConfidenceThresh}%</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[10px] font-mono text-slate-400 uppercase tracking-wider">
                Classified High-Confidence Tracks ({highConfidenceAssets.length})
              </div>
              <div className="space-y-1 max-h-56 overflow-y-auto">
                {highConfidenceAssets.slice(0, 12).map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between bg-[#0A1324] hover:bg-cyan-950/40 border border-slate-800 rounded p-2 transition-colors cursor-pointer"
                    onClick={() => {
                      onFlyToAsset(a);
                      onNotify?.(`Maven locked track on ${a.callsign}.`);
                    }}
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-bold text-white truncate flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                        <span>{a.callsign}</span>
                        <span className="text-[9px] text-cyan-300">({a.type})</span>
                      </div>
                      <div className="text-[9.5px] text-slate-400 truncate">
                        {a.lat.toFixed(3)}°, {a.lng.toFixed(3)}° · {a.mission}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono font-bold text-emerald-300">{a.confidenceScore ?? 92}% Conf</div>
                      <div className="text-[8.5px] text-slate-400">{a.source || 'Maven CV'}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'ooda' && (
          <div className="space-y-3">
            <div className="grid grid-cols-4 gap-1.5">
              {(['observe', 'orient', 'decide', 'act'] as const).map((phase) => (
                <button
                  key={phase}
                  type="button"
                  onClick={() => setOodaPhase(phase)}
                  className={`py-2 px-2 rounded font-mono font-bold text-[11px] uppercase tracking-wider transition-colors border ${
                    oodaPhase === phase
                      ? 'bg-amber-600 text-white border-amber-400 shadow'
                      : 'bg-[#0A1324] text-slate-400 border-slate-800 hover:text-white'
                  }`}
                >
                  {phase}
                </button>
              ))}
            </div>

            <div className="rounded-lg bg-[#0A1324] border border-slate-800 p-3 space-y-2">
              <div className="font-mono font-bold text-amber-300 capitalize flex items-center gap-1.5">
                <Activity className="h-4 w-4" />
                <span>OODA Phase: {oodaPhase.toUpperCase()}</span>
              </div>
              {oodaPhase === 'observe' && (
                <div className="text-slate-300 text-[10.5px] space-y-1 font-mono">
                  <p>· Monitoring {assets.length} live telemetry tracks across global airspace, maritime, and satellite links.</p>
                  <p>· Continuous radar and ADS-B signal collection via AWS GeoInt ingest pipelines.</p>
                </div>
              )}
              {oodaPhase === 'orient' && (
                <div className="text-slate-300 text-[10.5px] space-y-1 font-mono">
                  <p>· Spatial correlation against sovereign boundaries, choke points, and active investigation pins.</p>
                  <p>· Bayesian hypothesis evaluation and contradiction checking in progress.</p>
                </div>
              )}
              {oodaPhase === 'decide' && (
                <div className="text-slate-300 text-[10.5px] space-y-1 font-mono">
                  <p>· Recommended Sensor Tasking Orders: {taskingOrders.length} active sensor queues.</p>
                  <p>· Optimal coverage trajectory computed for high-priority AOIs.</p>
                </div>
              )}
              {oodaPhase === 'act' && (
                <div className="text-slate-300 text-[10.5px] space-y-1 font-mono">
                  <p>· Execute automated sensor cueing or publish early warning telemetry alert.</p>
                  <p>· Dispatch encrypted situation report to operational command nodes.</p>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'gods_view' && (
          <div className="space-y-3">
            <div className="rounded-lg bg-[#0A1324] border border-slate-800 p-3 space-y-2">
              <div className="font-mono font-bold text-teal-300 flex items-center gap-1.5">
                <ShieldAlert className="h-4 w-4" />
                <span>God's Strategic Command Theater</span>
              </div>
              <p className="text-slate-300 text-[10.5px]">
                Global macroscopic telemetry umbrella with real-time vector synchronization, sun terminator solar alignment, and instantaneous theater-to-tactical Mud Dive transition.
              </p>
              <div className="grid grid-cols-3 gap-2 pt-1 font-mono">
                <div className="rounded bg-[#060A12] p-2 border border-slate-800 text-center">
                  <div className="text-cyan-300 font-bold text-sm">{assets.length}</div>
                  <div className="text-[9px] text-slate-400">Total Live Tracks</div>
                </div>
                <div className="rounded bg-[#060A12] p-2 border border-slate-800 text-center">
                  <div className="text-amber-300 font-bold text-sm">{taskingOrders.length}</div>
                  <div className="text-[9px] text-slate-400">Active Sensor Tasks</div>
                </div>
                <div className="rounded bg-[#060A12] p-2 border border-slate-800 text-center">
                  <div className="text-emerald-300 font-bold text-sm">99.98%</div>
                  <div className="text-[9px] text-slate-400">Telemetry Uptime</div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between border-t border-slate-800 pt-2 text-[9.5px] font-mono text-slate-400">
        <span>PALANTIR GOTHAM GAIA // MAVEN INTEGRATED</span>
        <button
          type="button"
          onClick={onClose}
          className="px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 text-white font-semibold"
        >
          Close Console
        </button>
      </div>
    </div>
  );
}
