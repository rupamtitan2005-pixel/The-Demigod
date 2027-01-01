/**
 * @module godsEye/aiActions
 * Action schema, client caller, and deterministic offline fallback parser for
 * the God's Eye View "Ask the Planet" AI command bar.
 * Mirrors the executable voice/copilot action model of bilawalsidhu/gods-eye-view.
 */

import { CITY_POIS, GOD_EYE_CITY_KEYS } from './cityPois';
import type { GodEyeSensorStyle } from './sensorWarp';

export type GodEyeCameraMode = 'free' | 'pilot' | 'chase' | 'overhead';

export interface GodEyeAiAction {
  type:
    | 'fly_to_location'
    | 'set_visual_style'
    | 'control_cockpit'
    | 'track_nearest'
    | 'set_cyber_sonar'
    | 'set_detection'
    | 'set_orbit'
    | 'set_scope'
    | 'set_layer_visibility'
    | 'annotate_map'
    | 'clear_annotations'
    | 'control_radio'
    | 'zoom_to_globe';
  lat?: number;
  lon?: number;
  altKm?: number;
  label?: string;
  note?: string;
  style?: GodEyeSensorStyle;
  ironbow?: boolean;
  blackHot?: boolean;
  mode?: GodEyeCameraMode;
  domain?: 'military' | 'flight' | 'satellite' | 'vessel' | 'train';
  enabled?: boolean;
  layer?:
    | 'flights'
    | 'military'
    | 'vessels'
    | 'satellites'
    | 'trains'
    | 'earthquakes'
    | 'events'
    | 'cables'
    | 'pois';
  visible?: boolean;
  action?: 'play' | 'stop' | 'next';
}

export interface GodEyeAiResponse {
  answer: string;
  actions: GodEyeAiAction[];
  source: 'gemini' | 'local';
}

export interface GodEyeAiContext {
  lat: number;
  lon: number;
  altKm: number;
  sensorStyle: GodEyeSensorStyle;
  counts: Record<string, number>;
}

const KNOWN_LOCATIONS: Array<{
  aliases: string[];
  label: string;
  lat: number;
  lon: number;
  altKm: number;
}> = [
  ...GOD_EYE_CITY_KEYS.map((key) => {
    const city = CITY_POIS[key];
    const p = city.pois[0];
    return {
      aliases: [key, city.name.toLowerCase()],
      label: `${city.name} (${p.name})`,
      lat: p.lat,
      lon: p.lon,
      altKm: 2400,
    };
  }),
  { aliases: ['new york', 'nyc', 'manhattan'], label: 'New York City', lat: 40.7128, lon: -74.006, altKm: 2200 },
  { aliases: ['san francisco', 'sf', 'golden gate'], label: 'San Francisco', lat: 37.7749, lon: -122.4194, altKm: 2200 },
  { aliases: ['delhi', 'new delhi', 'india'], label: 'New Delhi, India', lat: 28.6139, lon: 77.209, altKm: 3200 },
  { aliases: ['mumbai', 'bombay'], label: 'Mumbai, India', lat: 19.076, lon: 72.8777, altKm: 2400 },
  { aliases: ['dubai', 'uae'], label: 'Dubai, UAE', lat: 25.2048, lon: 55.2708, altKm: 2200 },
  { aliases: ['singapore'], label: 'Singapore', lat: 1.3521, lon: 103.8198, altKm: 2100 },
  { aliases: ['sydney'], label: 'Sydney, Australia', lat: -33.8688, lon: 151.2093, altKm: 2400 },
  { aliases: ['kyiv', 'ukraine'], label: 'Kyiv, Ukraine', lat: 50.4501, lon: 30.5234, altKm: 2600 },
  { aliases: ['taipei', 'taiwan'], label: 'Taipei, Taiwan', lat: 25.033, lon: 121.5654, altKm: 2400 },
  { aliases: ['dc', 'washington', 'pentagon'], label: 'Washington D.C.', lat: 38.8719, lon: -77.0563, altKm: 2200 },
  { aliases: ['hormuz', 'persian gulf'], label: 'Strait of Hormuz', lat: 26.5667, lon: 56.25, altKm: 2600 },
  { aliases: ['suez'], label: 'Suez Canal', lat: 30.5852, lon: 32.2654, altKm: 2400 },
];

/**
 * Deterministic instant fallback parser so tactical voice/text commands always
 * execute cleanly even if the Gemini backend key is unavailable or busy.
 */
export function parseLocalGodEyeCommand(rawPrompt: string): GodEyeAiResponse {
  const prompt = rawPrompt.trim();
  const q = prompt.toLowerCase();
  const actions: GodEyeAiAction[] = [];
  const notes: string[] = [];

  // Visual style switching
  if (/\b(flir|thermal|infrared|ir|ironbow|black hot|bhot|white hot|whot)\b/.test(q)) {
    const ironbow = /\bironbow\b/.test(q);
    const blackHot = /\b(black hot|bhot)\b/.test(q);
    actions.push({ type: 'set_visual_style', style: 'thermal', ironbow, blackHot });
    notes.push(`Switched optics to FLIR Thermal${ironbow ? ' (Ironbow)' : blackHot ? ' (BHOT)' : ' (WHOT)'}`);
  } else if (/\b(nvg|night vision|phosphor|surveillance)\b/.test(q)) {
    actions.push({ type: 'set_visual_style', style: 'surveillance' });
    notes.push('Engaged Gen-3 NVG phosphor optics');
  } else if (/\b(noir|black and white|monochrome|b&w)\b/.test(q)) {
    actions.push({ type: 'set_visual_style', style: 'noir' });
    notes.push('Switched to Silver Noir film optics');
  } else if (/\b(crt|retro|scanline|arcade)\b/.test(q)) {
    actions.push({ type: 'set_visual_style', style: 'retro' });
    notes.push('Switched to Retro CRT grille mode');
  } else if (/\b(anime|cel|cartoon|atlas)\b/.test(q)) {
    actions.push({ type: 'set_visual_style', style: 'anime' });
    notes.push('Switched to Cel Atlas mode');
  } else if (/\b(optical|normal|daylight|default view|reset optics)\b/.test(q)) {
    actions.push({ type: 'set_visual_style', style: 'optical' });
    notes.push('Restored standard Optical sensor');
  }

  // Pilot / cockpit / chase / overhead camera modes
  if (/\b(exit pilot|free cam|free camera|exit cockpit|unlock)\b/.test(q)) {
    actions.push({ type: 'control_cockpit', mode: 'free' });
    notes.push('Released camera to free orbit');
  } else if (/\b(pilot|cockpit|first person|fpv)\b/.test(q)) {
    const domain = /\b(sat|satellite)\b/.test(q)
      ? 'satellite'
      : /\b(ship|vessel)\b/.test(q)
      ? 'vessel'
      : /\b(train|rail)\b/.test(q)
      ? 'train'
      : /\b(mil|fighter|jet)\b/.test(q)
      ? 'military'
      : 'flight';
    actions.push({ type: 'track_nearest', domain });
    actions.push({ type: 'control_cockpit', mode: 'pilot' });
    notes.push(`Entered Pilot cockpit view on live ${domain} track`);
  } else if (/\b(chase|follow|tail)\b/.test(q)) {
    const domain = /\b(mil|fighter|jet)\b/.test(q)
      ? 'military'
      : /\b(sat|satellite)\b/.test(q)
      ? 'satellite'
      : /\b(ship|vessel)\b/.test(q)
      ? 'vessel'
      : 'flight';
    actions.push({ type: 'track_nearest', domain });
    actions.push({ type: 'control_cockpit', mode: 'chase' });
    notes.push(`Locked chase camera behind live ${domain}`);
  } else if (/\b(overhead|top down|nadir)\b/.test(q)) {
    actions.push({ type: 'control_cockpit', mode: 'overhead' });
    notes.push('Switched to overhead tactical lock');
  } else if (/\b(track|lock)\b/.test(q) && /\b(jet|mil|military|flight|aircraft|plane|sat|satellite|vessel|ship|train)\b/.test(q)) {
    const domain = /\b(jet|mil|military)\b/.test(q)
      ? 'military'
      : /\b(sat|satellite)\b/.test(q)
      ? 'satellite'
      : /\b(vessel|ship)\b/.test(q)
      ? 'vessel'
      : /\b(train|rail)\b/.test(q)
      ? 'train'
      : 'flight';
    actions.push({ type: 'track_nearest', domain });
    notes.push(`Tracking live ${domain} target`);
  }

  // Cyber sonar
  if (/\b(sonar|radar|sweep|pulse)\b/.test(q)) {
    const disable = /\b(off|disable|hide|stop)\b/.test(q);
    actions.push({ type: 'set_cyber_sonar', enabled: !disable });
    notes.push(disable ? 'Cyber sonar sweep disabled' : 'Cyber sonar sweep active');
  }

  // Detection brackets
  if (/\b(detect|detection|bracket|brackets|hud boxes|boxes)\b/.test(q)) {
    const disable = /\b(off|disable|hide)\b/.test(q);
    actions.push({ type: 'set_detection', enabled: !disable });
    notes.push(disable ? 'Detection brackets hidden' : 'Target detection brackets enabled');
  }

  // Orbit / scope / reset
  if (/\b(orbit|spin|rotate)\b/.test(q)) {
    const disable = /\b(off|stop|pause|disable)\b/.test(q);
    actions.push({ type: 'set_orbit', enabled: !disable });
    notes.push(disable ? 'Camera orbit paused' : 'Auto-orbit engaged');
  }
  if (/\b(scope|keyhole|aperture|vignette)\b/.test(q)) {
    const disable = /\b(off|disable|hide)\b/.test(q);
    actions.push({ type: 'set_scope', enabled: !disable });
    notes.push(disable ? 'Keyhole scope mask off' : 'Keyhole scope mask on');
  }
  if (/\b(reset globe|zoom out|full globe|planet view|globe view)\b/.test(q)) {
    actions.push({ type: 'zoom_to_globe' });
    notes.push('Reset camera to global overview');
  }

  // Layers
  const layerRules: Array<[RegExp, GodEyeAiAction['layer'], string]> = [
    [/\b(wildfire|wildfires|fire|volcano|storm|eonet|hazard|events)\b/, 'events', 'NASA EONET live hazards'],
    [/\b(cable|cables|fiber|subsea|submarine|undersea)\b/, 'cables', 'submarine fiber cables'],
    [/\b(quake|quakes|earthquake|earthquakes|seismic)\b/, 'earthquakes', 'USGS earthquakes'],
    [/\b(ship|ships|vessel|vessels|ais|maritime)\b/, 'vessels', 'AIS vessels'],
    [/\b(sat|satellite|satellites|orbit)\b/, 'satellites', 'live satellites'],
    [/\b(train|trains|rail)\b/, 'trains', 'GPS rail'],
    [/\b(military|mil air|fighters)\b/, 'military', 'military aircraft'],
  ];
  for (const [re, layer, label] of layerRules) {
    if (re.test(q) && /\b(show|hide|enable|disable|toggle|layer|on|off)\b/.test(q)) {
      const hide = /\b(hide|disable|off)\b/.test(q);
      actions.push({ type: 'set_layer_visibility', layer, visible: !hide });
      notes.push(`${hide ? 'Hidden' : 'Showing'} ${label}`);
    }
  }

  // Radio
  if (/\b(radio|music|broadcast|station|audio)\b/.test(q)) {
    const stop = /\b(stop|pause|mute|off)\b/.test(q);
    const next = /\b(next|skip|change)\b/.test(q);
    actions.push({ type: 'control_radio', action: stop ? 'stop' : next ? 'next' : 'play' });
    notes.push(stop ? 'Stopped live radio stream' : next ? 'Tuned next global radio station' : 'Tuned live public radio');
  }

  // Clear annotations
  if (/\b(clear|remove)\b/.test(q) && /\b(pin|pins|note|notes|annotation|annotations|marker|markers)\b/.test(q)) {
    actions.push({ type: 'clear_annotations' });
    notes.push('Cleared globe annotations');
  }

  // Location fly-to + optional pin
  for (const loc of KNOWN_LOCATIONS) {
    if (loc.aliases.some((alias) => q.includes(alias))) {
      actions.push({
        type: 'fly_to_location',
        lat: loc.lat,
        lon: loc.lon,
        altKm: loc.altKm,
        label: loc.label,
      });
      if (/\b(pin|mark|annotate|flag)\b/.test(q)) {
        actions.push({
          type: 'annotate_map',
          lat: loc.lat,
          lon: loc.lon,
          label: loc.label,
          note: prompt.slice(0, 80),
        });
      }
      notes.push(`Slewed optics to ${loc.label}`);
      break;
    }
  }

  if (actions.length === 0) {
    return {
      answer:
        'Try commands like "FLIR Tokyo", "Pilot nearest military jet", "Enable sonar", "Show submarine cables", "Play radio", or "Reset globe".',
      actions: [],
      source: 'local',
    };
  }

  return {
    answer: notes.join(' · ') + '.',
    actions,
    source: 'local',
  };
}

/** Query the server-side Gemini Interactions endpoint with deterministic fallback. */
export async function askGodEyePlanet(
  prompt: string,
  context: GodEyeAiContext,
  signal?: AbortSignal
): Promise<GodEyeAiResponse> {
  try {
    const resp = await fetch('/api/godseye/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, context }),
      signal,
    });
    if (!resp.ok) {
      return parseLocalGodEyeCommand(prompt);
    }
    const data = (await resp.json()) as { answer?: unknown; actions?: unknown };
    const answer = typeof data.answer === 'string' && data.answer.trim() ? data.answer.trim() : '';
    const actions = Array.isArray(data.actions)
      ? (data.actions.filter(
          (a): a is GodEyeAiAction =>
            Boolean(a && typeof a === 'object' && typeof (a as { type?: unknown }).type === 'string')
        ))
      : [];
    if (!answer && actions.length === 0) {
      return parseLocalGodEyeCommand(prompt);
    }
    return {
      answer: answer || 'Executed tactical command.',
      actions,
      source: 'gemini',
    };
  } catch {
    return parseLocalGodEyeCommand(prompt);
  }
}
