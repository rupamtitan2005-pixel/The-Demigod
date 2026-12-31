export type RealTimeSatelliteFeedId =
  | 'none'
  | 'esri-world-imagery'
  | 'esri-clarity'
  | 'esri-topo'
  | 'esri-dark-gray'
  | 'esri-ocean'
  | 'esri-shaded-relief'
  | 'eox-sentinel2-2024'
  | 'nasa-viirs-noaa20'
  | 'nasa-gibs-truecolor'
  | 'nasa-modis-swir'
  | 'nasa-black-marble'
  | 'nasa-blue-marble'
  | 'viirs-thermal'
  | 'global-clouds'
  | 'rainviewer-radar';

export type SatelliteFeedCategory = 'base' | 'esri' | 'orbital' | 'live';

export interface SatelliteFeedMeta {
  id: RealTimeSatelliteFeedId;
  label: string;
  shortLabel: string;
  provider: string;
  category: SatelliteFeedCategory;
  description: string;
  maxZoom: number;
  defaultOpacity: number;
}

export const SATELLITE_FEED_CATALOG: SatelliteFeedMeta[] = [
  {
    id: 'none',
    label: 'Google Satellite (Default)',
    shortLabel: 'Google Sat',
    provider: 'Google',
    category: 'base',
    description: 'High-resolution default satellite basemap',
    maxZoom: 21,
    defaultOpacity: 1,
  },
  // Esri / ArcGIS Verified Keyless High-Resolution & Tactical Basemaps
  {
    id: 'esri-world-imagery',
    label: 'Esri World Imagery',
    shortLabel: 'Esri Imagery',
    provider: 'Esri / Maxar',
    category: 'esri',
    description: 'Sub-meter Maxar/Earthstar mosaic (zoom 18)',
    maxZoom: 18,
    defaultOpacity: 1,
  },
  {
    id: 'esri-clarity',
    label: 'Esri World Imagery Clarity',
    shortLabel: 'Esri Clarity',
    provider: 'Esri Wayback',
    category: 'esri',
    description: 'Low-cloud orthorectified archive imagery',
    maxZoom: 18,
    defaultOpacity: 1,
  },
  {
    id: 'esri-topo',
    label: 'Esri World Topographic',
    shortLabel: 'Esri Topo',
    provider: 'Esri',
    category: 'esri',
    description: 'Elevation contours, roads & place labels',
    maxZoom: 18,
    defaultOpacity: 1,
  },
  {
    id: 'esri-dark-gray',
    label: 'Esri Dark Gray Tactical',
    shortLabel: 'Esri Dark',
    provider: 'Esri',
    category: 'esri',
    description: 'Low-glare dark canvas for vector tracking',
    maxZoom: 16,
    defaultOpacity: 1,
  },
  {
    id: 'esri-ocean',
    label: 'Esri Ocean Bathymetry',
    shortLabel: 'Esri Ocean',
    provider: 'Esri / GEBCO',
    category: 'esri',
    description: 'Seafloor trenches, ridges & maritime basins',
    maxZoom: 13,
    defaultOpacity: 1,
  },
  {
    id: 'esri-shaded-relief',
    label: 'Esri Shaded Relief',
    shortLabel: 'Esri Relief',
    provider: 'Esri',
    category: 'esri',
    description: 'Clean terrain hillshade for chokepoints',
    maxZoom: 13,
    defaultOpacity: 0.9,
  },
  // ESA Copernicus Sentinel-2 & NASA Earthdata Orbital Imagery
  {
    id: 'eox-sentinel2-2024',
    label: 'Sentinel-2 Cloudless 2024',
    shortLabel: 'Sentinel-2',
    provider: 'ESA / EOX',
    category: 'orbital',
    description: '10m global Copernicus cloud-free mosaic',
    maxZoom: 14,
    defaultOpacity: 1,
  },
  {
    id: 'nasa-viirs-noaa20',
    label: 'VIIRS NOAA-20 True Color',
    shortLabel: 'VIIRS NOAA-20',
    provider: 'NASA GIBS',
    category: 'orbital',
    description: 'Recent daily 375m global polar-orbit pass',
    maxZoom: 9,
    defaultOpacity: 0.92,
  },
  {
    id: 'nasa-gibs-truecolor',
    label: 'MODIS Terra True Color',
    shortLabel: 'MODIS Terra',
    provider: 'NASA GIBS',
    category: 'orbital',
    description: 'Daily optical reflectance & storm tracks',
    maxZoom: 9,
    defaultOpacity: 0.88,
  },
  {
    id: 'nasa-modis-swir',
    label: 'MODIS SWIR False-Color (7-2-1)',
    shortLabel: 'MODIS SWIR',
    provider: 'NASA GIBS',
    category: 'orbital',
    description: 'Highlights floods, burn scars, smoke & snow',
    maxZoom: 9,
    defaultOpacity: 0.9,
  },
  {
    id: 'nasa-black-marble',
    label: 'VIIRS Black Marble Nightlights',
    shortLabel: 'Black Marble',
    provider: 'NASA GIBS',
    category: 'orbital',
    description: 'Nighttime grid lights & urban footprint',
    maxZoom: 8,
    defaultOpacity: 0.92,
  },
  {
    id: 'nasa-blue-marble',
    label: 'Blue Marble Bathymetry',
    shortLabel: 'Blue Marble',
    provider: 'NASA GIBS',
    category: 'orbital',
    description: 'Global shaded relief & ocean bathymetry',
    maxZoom: 8,
    defaultOpacity: 0.95,
  },
  // Live Thermal, Cloud & Precipitation Radar
  {
    id: 'viirs-thermal',
    label: 'VIIRS Thermal Anomalies',
    shortLabel: 'VIIRS Thermal',
    provider: 'NASA FIRMS',
    category: 'live',
    description: 'Active wildfires, flares & heat hotspots',
    maxZoom: 9,
    defaultOpacity: 0.82,
  },
  {
    id: 'global-clouds',
    label: 'Global Cloud Top Pressure',
    shortLabel: 'Cloud Radar',
    provider: 'NASA GIBS',
    category: 'live',
    description: 'Cloud deck altitude & cyclone fronts',
    maxZoom: 9,
    defaultOpacity: 0.72,
  },
  {
    id: 'rainviewer-radar',
    label: 'Live Precipitation Radar',
    shortLabel: 'RainViewer',
    provider: 'RainViewer',
    category: 'live',
    description: 'Real-time global weather radar mosaic',
    maxZoom: 10,
    defaultOpacity: 0.68,
  },
];

export function getSatelliteFeedMeta(id: RealTimeSatelliteFeedId): SatelliteFeedMeta {
  return SATELLITE_FEED_CATALOG.find((item) => item.id === id) ?? SATELLITE_FEED_CATALOG[0];
}

export function getUtcDateDaysAgo(daysAgo: number, now: Date = new Date()): string {
  const copy = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - daysAgo));
  return copy.toISOString().slice(0, 10);
}

export function resolveSatelliteTileUrl(params: {
  feed: RealTimeSatelliteFeedId;
  zoom: number;
  x: number;
  y: number;
  radarTileTemplate?: string | null;
  now?: Date;
  dateIso?: string | null;
}): string {
  const { feed, zoom, y, radarTileTemplate, now, dateIso } = params;
  if (feed === 'none' || zoom < 0) return '';

  const maxIndex = Math.pow(2, zoom);
  if (y < 0 || y >= maxIndex) return '';
  const wrapX = ((params.x % maxIndex) + maxIndex) % maxIndex;
  const meta = getSatelliteFeedMeta(feed);
  if (zoom > meta.maxZoom) return '';

  // Yesterday UTC ensures complete global daily coverage for NASA GIBS polar-orbit mosaics.
  const latestDay = getUtcDateDaysAgo(1, now);
  const gibsDay = (() => {
    if (!dateIso || !/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return latestDay;
    if (dateIso > latestDay) return latestDay;
    if (dateIso < '2012-05-08') return '2012-05-08';
    return dateIso;
  })();

  switch (feed) {
    case 'esri-world-imagery':
      return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zoom}/${y}/${wrapX}`;
    case 'esri-clarity':
      return `https://clarity.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/${zoom}/${y}/${wrapX}`;
    case 'esri-topo':
      return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/${zoom}/${y}/${wrapX}`;
    case 'esri-dark-gray':
      return `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/${zoom}/${y}/${wrapX}`;
    case 'esri-ocean':
      return `https://server.arcgisonline.com/ArcGIS/rest/services/Ocean/World_Ocean_Base/MapServer/tile/${zoom}/${y}/${wrapX}`;
    case 'esri-shaded-relief':
      return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Shaded_Relief/MapServer/tile/${zoom}/${y}/${wrapX}`;
    case 'eox-sentinel2-2024':
      return `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/GoogleMapsCompatible/${zoom}/${y}/${wrapX}.jpg`;
    case 'nasa-viirs-noaa20':
      return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_NOAA20_CorrectedReflectance_TrueColor/default/${gibsDay}/GoogleMapsCompatible_Level9/${zoom}/${y}/${wrapX}.jpg`;
    case 'nasa-gibs-truecolor':
      return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/MODIS_Terra_CorrectedReflectance_TrueColor/default/${gibsDay}/GoogleMapsCompatible_Level9/${zoom}/${y}/${wrapX}.jpg`;
    case 'nasa-modis-swir':
      return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/MODIS_Aqua_CorrectedReflectance_Bands721/default/${gibsDay}/GoogleMapsCompatible_Level9/${zoom}/${y}/${wrapX}.jpg`;
    case 'nasa-black-marble':
      return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/${zoom}/${y}/${wrapX}.png`;
    case 'nasa-blue-marble':
      return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/${zoom}/${y}/${wrapX}.jpeg`;
    case 'viirs-thermal':
      return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_SNPP_Thermal_Anomalies_375m_All/default/${gibsDay}/GoogleMapsCompatible_Level9/${zoom}/${y}/${wrapX}.png`;
    case 'global-clouds':
      return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/MODIS_Terra_Cloud_Top_Pressure_Day/default/${gibsDay}/GoogleMapsCompatible_Level9/${zoom}/${y}/${wrapX}.png`;
    case 'rainviewer-radar':
      if (!radarTileTemplate) return '';
      return radarTileTemplate
        .replace('{z}', String(zoom))
        .replace('{x}', String(wrapX))
        .replace('{y}', String(y));
    default:
      return '';
  }
}
