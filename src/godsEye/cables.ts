/**
 * @module godsEye/cables
 * Published real-world trans-oceanic submarine fiber-optic cable corridors
 * for the God's Eye View infrastructure layer. Coordinates follow public
 * landing stations and great-circle ocean crossings.
 */

export interface SubmarineCable {
  id: string;
  name: string;
  lengthKm: number;
  capacityTbps: number;
  year: number;
  owners: string;
  landingPoints: string;
  color: string;
  coords: Array<[number, number]>; // [lat, lon]
}

export const SUBMARINE_CABLES: SubmarineCable[] = [
  {
    id: 'marea',
    name: 'MAREA',
    lengthKm: 6600,
    capacityTbps: 200,
    year: 2018,
    owners: 'Meta, Microsoft, Telxius',
    landingPoints: 'Virginia Beach, US ↔ Bilbao, ES',
    color: '#22d3ee',
    coords: [
      [36.85, -75.98],
      [37.5, -64.0],
      [39.8, -48.0],
      [41.5, -31.0],
      [43.1, -14.0],
      [43.36, -3.03],
    ],
  },
  {
    id: 'dunant',
    name: 'Dunant',
    lengthKm: 6400,
    capacityTbps: 250,
    year: 2021,
    owners: 'Google',
    landingPoints: 'Virginia Beach, US ↔ Saint-Hilaire-de-Riez, FR',
    color: '#38bdf8',
    coords: [
      [36.85, -75.98],
      [40.0, -60.0],
      [44.2, -42.0],
      [46.1, -24.0],
      [46.72, -1.95],
    ],
  },
  {
    id: 'grace-hopper',
    name: 'Grace Hopper',
    lengthKm: 6250,
    capacityTbps: 352,
    year: 2022,
    owners: 'Google',
    landingPoints: 'Bellport, US ↔ Bude, UK / Bilbao, ES',
    color: '#818cf8',
    coords: [
      [40.75, -72.94],
      [42.8, -56.0],
      [45.5, -39.0],
      [48.2, -21.0],
      [50.83, -4.55],
    ],
  },
  {
    id: 'havfrue',
    name: 'Havfrue / AEC-2',
    lengthKm: 7200,
    capacityTbps: 108,
    year: 2020,
    owners: 'Google, Meta, Aqua Comms, Bulk',
    landingPoints: 'Wall Township, US ↔ Blaabjerg, DK',
    color: '#34d399',
    coords: [
      [40.15, -74.05],
      [44.0, -56.0],
      [50.5, -38.0],
      [55.5, -18.0],
      [58.0, -4.0],
      [55.74, 8.23],
    ],
  },
  {
    id: 'curie',
    name: 'Curie',
    lengthKm: 10500,
    capacityTbps: 72,
    year: 2020,
    owners: 'Google',
    landingPoints: 'El Segundo, US ↔ Valparaíso, CL',
    color: '#f59e0b',
    coords: [
      [33.92, -118.42],
      [22.0, -112.0],
      [11.5, -96.0],
      [1.0, -86.0],
      [-12.0, -80.5],
      [-23.5, -74.5],
      [-33.04, -71.63],
    ],
  },
  {
    id: 'equiano',
    name: 'Equiano',
    lengthKm: 15000,
    capacityTbps: 144,
    year: 2022,
    owners: 'Google',
    landingPoints: 'Lisbon, PT ↔ Lagos, NG ↔ Cape Town, ZA',
    color: '#a78bfa',
    coords: [
      [38.72, -9.14],
      [28.0, -18.5],
      [15.0, -20.5],
      [4.5, -8.5],
      [6.44, 3.42],
      [-4.0, 6.5],
      [-18.0, 10.2],
      [-33.92, 18.42],
    ],
  },
  {
    id: 'two-africa-west',
    name: '2Africa (West/Med)',
    lengthKm: 45000,
    capacityTbps: 180,
    year: 2024,
    owners: 'Meta, China Mobile, MTN, Orange, Vodafone',
    landingPoints: 'Barcelona, ES ↔ Suez, EG ↔ Mumbai, IN',
    color: '#fb7185',
    coords: [
      [41.38, 2.17],
      [37.2, 12.2],
      [33.5, 24.5],
      [31.2, 32.3],
      [24.0, 36.2],
      [12.8, 44.5],
      [14.2, 54.5],
      [18.92, 72.83],
    ],
  },
  {
    id: 'seamewe-5',
    name: 'SEA-ME-WE 5',
    lengthKm: 20000,
    capacityTbps: 24,
    year: 2016,
    owners: 'Global Consortium (19 operators)',
    landingPoints: 'Marseille, FR ↔ Suez ↔ Singapore',
    color: '#fbbf24',
    coords: [
      [43.3, 5.37],
      [36.5, 16.0],
      [31.25, 32.3],
      [20.5, 38.5],
      [12.5, 45.0],
      [10.0, 60.0],
      [6.9, 79.85],
      [5.0, 96.0],
      [1.35, 103.82],
    ],
  },
  {
    id: 'pacific-crossing',
    name: 'Faster (Trans-Pacific)',
    lengthKm: 9000,
    capacityTbps: 60,
    year: 2016,
    owners: 'Google, China Mobile, KDDI, Singtel',
    landingPoints: 'Bandon, US ↔ Chikura, JP',
    color: '#2dd4bf',
    coords: [
      [43.12, -124.41],
      [45.5, -142.0],
      [46.8, -162.0],
      [44.8, -178.0],
      [42.0, 164.0],
      [38.5, 151.0],
      [34.96, 139.96],
    ],
  },
  {
    id: 'jupiter',
    name: 'JUPITER',
    lengthKm: 14000,
    capacityTbps: 60,
    year: 2020,
    owners: 'Amazon, Meta, NTT, PCCW, SoftBank',
    landingPoints: 'Los Angeles, US ↔ Maruyama, JP ↔ Daet, PH',
    color: '#60a5fa',
    coords: [
      [33.74, -118.29],
      [30.5, -140.0],
      [27.5, -162.0],
      [26.5, 176.0],
      [29.5, 156.0],
      [35.0, 140.0],
      [24.0, 130.0],
      [14.11, 122.95],
    ],
  },
  {
    id: 'sjc',
    name: 'Southern Cross NEXT',
    lengthKm: 15840,
    capacityTbps: 72,
    year: 2022,
    owners: 'Spark, Telstra, Singtel, Vocus',
    landingPoints: 'Los Angeles, US ↔ Honolulu ↔ Sydney, AU',
    color: '#4ade80',
    coords: [
      [33.74, -118.29],
      [27.0, -138.0],
      [21.31, -157.86],
      [7.0, -170.0],
      [-10.0, 176.0],
      [-23.0, 163.0],
      [-33.87, 151.21],
    ],
  },
];

/** Sample smooth great-circle interpolated points along a submarine cable corridor. */
export function interpolateCablePath(
  coords: Array<[number, number]>,
  segmentsPerSpan = 8
): Array<{ lat: number; lng: number }> {
  const out: Array<{ lat: number; lng: number }> = [];
  for (let i = 0; i < coords.length - 1; i++) {
    const [lat1, lon1] = coords[i];
    const [lat2, lon2] = coords[i + 1];
    let dLon = lon2 - lon1;
    if (dLon > 180) dLon -= 360;
    if (dLon < -180) dLon += 360;
    for (let s = 0; s < segmentsPerSpan; s++) {
      const t = s / segmentsPerSpan;
      const lng = ((lon1 + dLon * t + 540) % 360) - 180;
      out.push({ lat: lat1 + (lat2 - lat1) * t, lng });
    }
  }
  const last = coords[coords.length - 1];
  if (last) out.push({ lat: last[0], lng: last[1] });
  return out;
}
