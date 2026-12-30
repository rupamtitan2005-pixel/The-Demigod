import React, { useEffect, useState } from 'react';
import { X, Globe2, MapPin, Loader2, ExternalLink, Plus } from 'lucide-react';
import {
  getWorldCountryByIso3,
  type LiveCountryMacroStats,
  type WorldCountryRecord,
} from '../data/worldCountries';
import { formatCoordPair } from '../utils/geo';

interface WorldCountryDetailPanelProps {
  country: WorldCountryRecord;
  onClose: () => void;
  onSelectBorderCountry: (borderCountry: WorldCountryRecord) => void;
  onAddToPins: (country: WorldCountryRecord) => void;
}

function formatUsdCompact(n: number): string {
  if (n >= 1e12) return `$${(n / 1e12).toFixed(2)}T`;
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  return `$${Math.round(n).toLocaleString()}`;
}

export function WorldCountryDetailPanel({
  country,
  onClose,
  onSelectBorderCountry,
  onAddToPins,
}: WorldCountryDetailPanelProps) {
  const [stats, setStats] = useState<LiveCountryMacroStats | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    setStats(null);
    setLoading(true);
    fetch(`/api/geoint/country-stats?iso3=${encodeURIComponent(country.iso3)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data && data.iso3 === country.iso3) {
          setStats(data as LiveCountryMacroStats);
        }
      })
      .catch(() => {
        // Offline / rate-limited fallback: static official profile still fully visible
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [country.iso3]);

  return (
    <div
      className="fixed bottom-12 left-3 z-40 w-[min(360px,92vw)] max-h-[68vh] flex flex-col rounded-xl bg-slate-950/95 text-white border border-sky-500/60 shadow-2xl backdrop-blur-md overflow-hidden"
      role="dialog"
      aria-label={`${country.name} full country dossier`}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2 px-3 py-2.5 border-b border-slate-800 bg-slate-900/90 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            {country.flag && <span className="text-lg leading-none">{country.flag}</span>}
            <h4 className="font-display text-sm font-bold text-white truncate">{country.name}</h4>
            <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-sky-950 text-sky-300 border border-sky-700/60 shrink-0">
              {country.iso2} / {country.iso3}
            </span>
          </div>
          <p className="text-[10.5px] text-slate-300 truncate mt-0.5">{country.officialName}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close country dossier"
          className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 shrink-0"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto desk-scroll px-3 py-2.5 space-y-2.5 text-[10.5px]">
        {/* Status Chips */}
        <div className="flex flex-wrap gap-1 font-mono text-[9.5px]">
          <span className="px-1.5 py-0.5 rounded bg-teal-950 text-teal-300 border border-teal-800">
            {country.independent ? (country.unMember ? 'UN Member State' : 'Independent') : 'Territory'}
          </span>
          <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 border border-slate-700">
            {country.subregion || country.region || 'Global'}
          </span>
          {country.landlocked ? (
            <span className="px-1.5 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-800">Landlocked</span>
          ) : (
            <span className="px-1.5 py-0.5 rounded bg-sky-950 text-sky-300 border border-sky-800">Coastal / Maritime</span>
          )}
          {country.incomeLevel && (
            <span className="px-1.5 py-0.5 rounded bg-indigo-950 text-indigo-300 border border-indigo-800">
              {country.incomeLevel}
            </span>
          )}
        </div>

        {/* Live World Bank Indicators */}
        <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2 space-y-1.5">
          <div className="flex items-center justify-between text-[9.5px] font-mono uppercase tracking-wider text-teal-300">
            <span>Live World Bank Indicators</span>
            {loading && (
              <span className="inline-flex items-center gap-1 text-slate-400 normal-case">
                <Loader2 className="h-3 w-3 animate-spin" /> Loading…
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px]">
            <div className="bg-slate-950/80 rounded p-1.5 border border-slate-800/80">
              <span className="text-slate-400 block text-[8.5px]">Population</span>
              <span className="text-white font-semibold">
                {stats?.population ? `${Math.round(stats.population.value).toLocaleString()} (${stats.population.year})` : '—'}
              </span>
            </div>
            <div className="bg-slate-950/80 rounded p-1.5 border border-slate-800/80">
              <span className="text-slate-400 block text-[8.5px]">GDP (USD)</span>
              <span className="text-white font-semibold">
                {stats?.gdpUsd ? `${formatUsdCompact(stats.gdpUsd.value)} (${stats.gdpUsd.year})` : '—'}
              </span>
            </div>
            <div className="bg-slate-950/80 rounded p-1.5 border border-slate-800/80">
              <span className="text-slate-400 block text-[8.5px]">GDP / Capita</span>
              <span className="text-white font-semibold">
                {stats?.gdpPerCapitaUsd ? `$${Math.round(stats.gdpPerCapitaUsd.value).toLocaleString()} (${stats.gdpPerCapitaUsd.year})` : '—'}
              </span>
            </div>
            <div className="bg-slate-950/80 rounded p-1.5 border border-slate-800/80">
              <span className="text-slate-400 block text-[8.5px]">Life Expectancy</span>
              <span className="text-white font-semibold">
                {stats?.lifeExpectancyYrs ? `${stats.lifeExpectancyYrs.value.toFixed(1)} yrs (${stats.lifeExpectancyYrs.year})` : '—'}
              </span>
            </div>
            <div className="bg-slate-950/80 rounded p-1.5 border border-slate-800/80">
              <span className="text-slate-400 block text-[8.5px]">Inflation (CPI)</span>
              <span className="text-white font-semibold">
                {stats?.inflationPct ? `${stats.inflationPct.value.toFixed(1)}% (${stats.inflationPct.year})` : '—'}
              </span>
            </div>
            <div className="bg-slate-950/80 rounded p-1.5 border border-slate-800/80">
              <span className="text-slate-400 block text-[8.5px]">Unemployment</span>
              <span className="text-white font-semibold">
                {stats?.unemploymentPct ? `${stats.unemploymentPct.value.toFixed(1)}% (${stats.unemploymentPct.year})` : '—'}
              </span>
            </div>
            <div className="bg-slate-950/80 rounded p-1.5 border border-slate-800/80">
              <span className="text-slate-400 block text-[8.5px]">Internet Users</span>
              <span className="text-white font-semibold">
                {stats?.internetUsersPct ? `${stats.internetUsersPct.value.toFixed(1)}% (${stats.internetUsersPct.year})` : '—'}
              </span>
            </div>
            <div className="bg-slate-950/80 rounded p-1.5 border border-slate-800/80">
              <span className="text-slate-400 block text-[8.5px]">Electricity Access</span>
              <span className="text-white font-semibold">
                {stats?.electricityAccessPct ? `${stats.electricityAccessPct.value.toFixed(1)}% (${stats.electricityAccessPct.year})` : '—'}
              </span>
            </div>
            {stats?.literacyPct && (
              <div className="col-span-2 bg-slate-950/80 rounded p-1.5 border border-slate-800/80">
                <span className="text-slate-400 block text-[8.5px]">Adult Literacy Rate</span>
                <span className="text-white font-semibold">
                  {stats.literacyPct.value.toFixed(1)}% ({stats.literacyPct.year})
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Full Official Geography & Identity Specifications */}
        <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-2 space-y-1 font-mono text-[10px]">
          <div className="flex justify-between gap-2">
            <span className="text-slate-400">Capital</span>
            <span className="text-white font-semibold text-right">{country.capital || '—'}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-400">Coordinates</span>
            <span className="text-slate-200 text-right">{formatCoordPair(country.lat, country.lng)}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-400">Area</span>
            <span className="text-white font-semibold text-right">
              {country.areaKm2 > 0 ? `${country.areaKm2.toLocaleString()} km²` : '—'}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-400">ISO / Numeric / IOC</span>
            <span className="text-slate-200 text-right">
              {country.iso2} / {country.iso3} / {country.ccn3 || '—'} / {country.cioc || '—'}
            </span>
          </div>
          {country.unRegionalGroup && (
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">UN Group</span>
              <span className="text-slate-200 text-right">{country.unRegionalGroup}</span>
            </div>
          )}
          {country.lendingType && (
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">WB Lending</span>
              <span className="text-slate-200 text-right">{country.lendingType}</span>
            </div>
          )}
          {country.demonym && (
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">Demonym</span>
              <span className="text-slate-200 text-right">{country.demonym}</span>
            </div>
          )}
          <div className="flex justify-between gap-2">
            <span className="text-slate-400">Dial / TLD</span>
            <span className="text-slate-200 text-right">
              {country.dialCodes.join(', ') || '—'} · {country.tld.join(', ') || '—'}
            </span>
          </div>
          <div className="pt-1 border-t border-slate-800/80">
            <span className="text-slate-400 block text-[9px]">Languages</span>
            <span className="text-slate-100">{country.languages.join(', ') || '—'}</span>
          </div>
          <div className="pt-1 border-t border-slate-800/80">
            <span className="text-slate-400 block text-[9px]">Currencies</span>
            <span className="text-slate-100">{country.currencies.join(', ') || '—'}</span>
          </div>
          {country.nativeNames.length > 0 && (
            <div className="pt-1 border-t border-slate-800/80">
              <span className="text-slate-400 block text-[9px]">Native Official Names</span>
              <span className="text-slate-100">{country.nativeNames.join(' · ')}</span>
            </div>
          )}
        </div>

        {/* Clickable Land Border Neighbors */}
        {country.borders.length > 0 && (
          <div className="space-y-1">
            <span className="text-[9.5px] font-mono uppercase tracking-wider text-slate-400">
              Land Borders ({country.borders.length})
            </span>
            <div className="flex flex-wrap gap-1">
              {country.borders.map((code) => {
                const nb = getWorldCountryByIso3(code);
                return (
                  <button
                    key={code}
                    type="button"
                    onClick={() => nb && onSelectBorderCountry(nb)}
                    className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-sky-900 border border-slate-700 hover:border-sky-500 text-[9.5px] font-mono text-slate-200 transition-colors"
                    title={nb ? `Jump to ${nb.name}` : code}
                  >
                    {nb?.flag ? `${nb.flag} ` : ''}
                    {nb ? nb.name : code}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <p className="text-[9px] font-mono text-slate-500 pt-1 border-t border-slate-800">
          Sources: mledoze/countries (ISO 3166) · World Bank Open Data API v2
        </p>
      </div>

      {/* Footer Actions */}
      <div className="px-3 py-2 border-t border-slate-800 bg-slate-900/90 flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => onAddToPins(country)}
          className="flex-1 py-1.5 px-2.5 rounded-lg bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1"
        >
          <Plus className="h-3.5 w-3.5" />
          Add to Case Pins
        </button>
        <a
          href={`https://www.openstreetmap.org/#map=5/${country.lat}/${country.lng}`}
          target="_blank"
          rel="noopener noreferrer"
          className="py-1.5 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] inline-flex items-center gap-1"
          title="Open in OpenStreetMap"
        >
          <Globe2 className="h-3.5 w-3.5 text-teal-400" />
          <ExternalLink className="h-3 w-3" />
        </a>
        <a
          href={`https://earth.google.com/web/@${country.lat},${country.lng},0a,1500000d,35y,0h,0t,0r`}
          target="_blank"
          rel="noopener noreferrer"
          className="py-1.5 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] inline-flex items-center gap-1"
          title="Inspect 3D in Google Earth"
        >
          <MapPin className="h-3.5 w-3.5 text-sky-400" />
          <ExternalLink className="h-3 w-3" />
        </a>
      </div>
    </div>
  );
}
