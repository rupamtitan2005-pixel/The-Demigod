export type AirlineTypeId =
  | 'full_service_mainline'
  | 'low_cost_carrier'
  | 'cargo_freighter'
  | 'regional_turboprop'
  | 'business_charter'
  | 'helicopter_evtol'
  | 'seaplane_bush'
  | 'military_state'
  | 'ultra_long_haul'
  | 'general_training';

export interface AirlineTypeCategory {
  id: AirlineTypeId;
  label: string;
  shortLabel: string;
  color: string;
  fleetExamples: string;
  typicalRange: string;
  description: string;
}

export interface AirlineReferenceFlight {
  flightCode: string;
  airline: string;
  origin: string;
  destination: string;
  scheduledDepLocal: string;
  scheduledArrLocal: string;
  aircraft: string;
  frequency: string;
  duration: string;
  airlineType: AirlineTypeId;
  terminalHint?: string;
}

export interface WorldAirlineHub {
  id: string;
  name: string;
  iata: string;
  icao: string;
  city: string;
  country: string;
  continent: 'Europe' | 'Asia' | 'North America' | 'South America' | 'Africa' | 'Oceania';
  lat: number;
  lng: number;
  operator: string;
  primaryAirline: string;
  airlineTypes: AirlineTypeId[];
  primaryType: AirlineTypeId;
  runways: string;
  terminals: number;
  elevationM: number;
  timezone: string;
  officialUrl: string;
  notes: string;
  referenceFlights: AirlineReferenceFlight[];
}

export type AdsbFlightPhase = 'departure' | 'arrival' | 'on_ground' | 'overflight';

export interface LiveAirportFlight {
  id: string;
  callsign: string;
  hex: string;
  registration?: string;
  aircraftType?: string;
  airline?: string;
  origin?: string;
  destination?: string;
  phase: AdsbFlightPhase;
  altitudeFt: number | null;
  groundSpeedKt: number | null;
  verticalRateFpm: number | null;
  trackDeg: number | null;
  distanceNm: number;
  squawk?: string;
  emergency?: string;
  lat?: number;
  lng?: number;
}

export interface AirportMetarSummary {
  icaoId: string;
  rawOb: string;
  tempC?: number | null;
  dewpC?: number | null;
  windDirDeg?: number | null;
  windSpeedKt?: number | null;
  visibility?: string | null;
  altimHpa?: number | null;
  reportTime?: string | null;
}

export interface AirportBoardResponse {
  hubId: string;
  icao: string;
  iata: string;
  provider: string;
  sourceUrl: string;
  live: boolean;
  fetchedAt: string;
  limitations: string;
  metar: AirportMetarSummary | null;
  flights: LiveAirportFlight[];
}

export interface OsmNearbyAirport {
  id: string;
  name: string;
  lat: number;
  lng: number;
  aerowayType: string;
  icao?: string;
  iata?: string;
  operator?: string;
  surface?: string;
  elevationM?: string;
  distanceKm: number;
}

export const AIRLINE_TYPE_CATEGORIES: AirlineTypeCategory[] = [
  {
    id: 'full_service_mainline',
    label: 'Full-Service Mainline Carriers',
    shortLabel: 'Mainline',
    color: '#38BDF8',
    fleetExamples: 'A350, B787, B777, A330, A321neo, B737 MAX',
    typicalRange: '1,500–13,000 km',
    description: 'Legacy flag carriers & global alliance hub airlines operating multi-cabin passenger & belly-cargo networks.',
  },
  {
    id: 'ultra_long_haul',
    label: 'Ultra-Long-Haul Flag Routes',
    shortLabel: 'Ultra-LH',
    color: '#8B5CF6',
    fleetExamples: 'A350-900ULR, B777-200LR, B787-9, A380',
    typicalRange: '14,000–18,700 km',
    description: 'Nonstop intercontinental trunk services exceeding 14 hours flight time across polar and transoceanic tracks.',
  },
  {
    id: 'low_cost_carrier',
    label: 'Low-Cost & Ultra-Low-Cost (LCC)',
    shortLabel: 'LCC / Budget',
    color: '#F59E0B',
    fleetExamples: 'A320neo, A321XLR, B737-800 / MAX 8-200',
    typicalRange: '400–5,500 km',
    description: 'High-utilization point-to-point narrowbody carriers focused on rapid turnarounds and single-class density.',
  },
  {
    id: 'cargo_freighter',
    label: 'Cargo & Heavy Freighter',
    shortLabel: 'Cargo',
    color: '#78716C',
    fleetExamples: 'B747-8F, B777F, MD-11F, A330-200F, B767-300F',
    typicalRange: '2,000–12,500 km',
    description: 'Dedicated express integrators and nose-loader heavy freighter operators moving global supply chains overnight.',
  },
  {
    id: 'regional_turboprop',
    label: 'Regional Jet & Turboprop',
    shortLabel: 'Regional',
    color: '#06B6D4',
    fleetExamples: 'ATR 72-600, Dash 8-400, CRJ900, Embraer E175/E195-E2',
    typicalRange: '150–2,800 km',
    description: 'Short-field regional feeders connecting secondary cities and island airports to international trunk hubs.',
  },
  {
    id: 'business_charter',
    label: 'Business Jet & Private Charter',
    shortLabel: 'BizJet',
    color: '#EAB308',
    fleetExamples: 'Gulfstream G650/G700, Global 7500, Challenger 350, Citation X',
    typicalRange: '1,000–14,200 km',
    description: 'Dedicated FBO executive terminals, fractional fleets, and on-demand corporate/diplomatic charter aviation.',
  },
  {
    id: 'helicopter_evtol',
    label: 'Helicopter, Medevac & Heliports',
    shortLabel: 'Heliport',
    color: '#10B981',
    fleetExamples: 'AW139, H145, S-76D, Bell 429, eVTOL Air Taxi',
    typicalRange: '50–750 km',
    description: 'Urban heliports, offshore energy crew-change shuttles, HEMS air ambulance, and vertical-lift corridors.',
  },
  {
    id: 'seaplane_bush',
    label: 'Seaplane, Amphibious & Bush STOL',
    shortLabel: 'Seaplane / STOL',
    color: '#22D3EE',
    fleetExamples: 'DHC-6 Twin Otter, DHC-2 Beaver, Cessna Caravan Amphibian',
    typicalRange: '40–950 km',
    description: 'Water-aerodrome floatplanes, glacier/mountain STOL strips, and remote island/archipelago lifeline operators.',
  },
  {
    id: 'military_state',
    label: 'Military Airlift, Tanker & State/VIP',
    shortLabel: 'Military / State',
    color: '#EF4444',
    fleetExamples: 'C-17, A400M, KC-46, VC-25A, A330 MRTT',
    typicalRange: '1,500–15,000 km',
    description: 'Strategic airlift wings, aerial refueling hubs, heads-of-state VIP fleets, and humanitarian response bases.',
  },
  {
    id: 'general_training',
    label: 'General Aviation & Flight Training',
    shortLabel: 'GA / Training',
    color: '#A855F7',
    fleetExamples: 'Cessna 172, Piper PA-28, Diamond DA42, Beechcraft Bonanza',
    typicalRange: '100–1,400 km',
    description: 'Civil flight schools, commercial pilot academies, aerial survey bases, and municipal general aviation fields.',
  },
];

export const AIRLINE_TYPE_BY_ID: Record<AirlineTypeId, AirlineTypeCategory> = Object.fromEntries(
  AIRLINE_TYPE_CATEGORIES.map((c) => [c.id, c])
) as Record<AirlineTypeId, AirlineTypeCategory>;

export const WORLD_AIRLINE_HUBS: WorldAirlineHub[] = [
  // EUROPE
  {
    id: 'egll-lhr',
    name: 'London Heathrow Airport',
    iata: 'LHR',
    icao: 'EGLL',
    city: 'London',
    country: 'United Kingdom',
    continent: 'Europe',
    lat: 51.47,
    lng: -0.4543,
    operator: 'Heathrow Airport Holdings',
    primaryAirline: 'British Airways / Virgin Atlantic',
    airlineTypes: ['full_service_mainline', 'ultra_long_haul', 'cargo_freighter'],
    primaryType: 'full_service_mainline',
    runways: '2 parallel (3,902 m / 3,660 m)',
    terminals: 4,
    elevationM: 25,
    timezone: 'Europe/London',
    officialUrl: 'https://www.heathrow.com/',
    notes: 'Europe’s busiest long-haul transatlantic & intercontinental gateway.',
    referenceFlights: [
      { flightCode: 'BA 117', airline: 'British Airways', origin: 'LHR', destination: 'JFK', scheduledDepLocal: '08:25', scheduledArrLocal: '11:20', aircraft: 'A350-1000', frequency: 'Daily', duration: '7h 55m', airlineType: 'full_service_mainline', terminalHint: 'T5' },
      { flightCode: 'SQ 317', airline: 'Singapore Airlines', origin: 'LHR', destination: 'SIN', scheduledDepLocal: '10:55', scheduledArrLocal: '07:50+1', aircraft: 'A380-800', frequency: 'Daily', duration: '12h 55m', airlineType: 'ultra_long_haul', terminalHint: 'T2' },
      { flightCode: 'QF 2', airline: 'Qantas', origin: 'LHR', destination: 'SYD (via SIN)', scheduledDepLocal: '20:45', scheduledArrLocal: '06:30+2', aircraft: 'A380-800', frequency: 'Daily', duration: '22h 45m', airlineType: 'ultra_long_haul', terminalHint: 'T3' },
    ],
  },
  {
    id: 'egss-stn',
    name: 'London Stansted Airport',
    iata: 'STN',
    icao: 'EGSS',
    city: 'London / Essex',
    country: 'United Kingdom',
    continent: 'Europe',
    lat: 51.886,
    lng: 0.2389,
    operator: 'MAG (Manchester Airports Group)',
    primaryAirline: 'Ryanair / Jet2',
    airlineTypes: ['low_cost_carrier', 'cargo_freighter', 'business_charter'],
    primaryType: 'low_cost_carrier',
    runways: '1 main (3,049 m)',
    terminals: 1,
    elevationM: 106,
    timezone: 'Europe/London',
    officialUrl: 'https://www.stanstedairport.com/',
    notes: 'Major European low-cost hub and dedicated FedEx/UPS freighter & diplomatic charter apron.',
    referenceFlights: [
      { flightCode: 'FR 202', airline: 'Ryanair', origin: 'STN', destination: 'DUB', scheduledDepLocal: '06:30', scheduledArrLocal: '07:50', aircraft: 'B737-8200', frequency: 'Multiple daily', duration: '1h 20m', airlineType: 'low_cost_carrier' },
      { flightCode: 'LS 1403', airline: 'Jet2', origin: 'STN', destination: 'PMI', scheduledDepLocal: '07:45', scheduledArrLocal: '11:10', aircraft: 'B737-800', frequency: 'Daily', duration: '2h 25m', airlineType: 'low_cost_carrier' },
      { flightCode: '5X 214', airline: 'UPS Airlines', origin: 'STN', destination: 'CGN', scheduledDepLocal: '23:10', scheduledArrLocal: '01:25+1', aircraft: 'B767-300F', frequency: 'Mon–Fri', duration: '1h 15m', airlineType: 'cargo_freighter' },
    ],
  },
  {
    id: 'eglw-bh',
    name: 'London Heliport (Battersea)',
    iata: '—',
    icao: 'EGLW',
    city: 'London',
    country: 'United Kingdom',
    continent: 'Europe',
    lat: 51.47,
    lng: -0.1783,
    operator: 'London Heliport Ltd',
    primaryAirline: 'Castle Air / Executive Charter',
    airlineTypes: ['helicopter_evtol', 'business_charter'],
    primaryType: 'helicopter_evtol',
    runways: '1 Thames riverside pad (38 × 21 m)',
    terminals: 1,
    elevationM: 6,
    timezone: 'Europe/London',
    officialUrl: 'https://www.londonheliport.co.uk/',
    notes: 'London’s sole CAA-licensed central vertical-lift heliport operating along the River Thames H4/H10 routes.',
    referenceFlights: [
      { flightCode: 'CAX 104', airline: 'Castle Air', origin: 'EGLW', destination: 'EGLL/Farnborough', scheduledDepLocal: '09:00', scheduledArrLocal: '09:18', aircraft: 'AW109SP', frequency: 'On-demand', duration: '18m', airlineType: 'helicopter_evtol' },
      { flightCode: 'VIP-H1', airline: 'Thames Rotor Charter', origin: 'EGLW', destination: 'EGKB (Biggin Hill)', scheduledDepLocal: '14:30', scheduledArrLocal: '14:44', aircraft: 'H145', frequency: 'On-demand', duration: '14m', airlineType: 'helicopter_evtol' },
    ],
  },
  {
    id: 'eddf-fra',
    name: 'Frankfurt Airport',
    iata: 'FRA',
    icao: 'EDDF',
    city: 'Frankfurt',
    country: 'Germany',
    continent: 'Europe',
    lat: 50.0379,
    lng: 8.5622,
    operator: 'Fraport AG',
    primaryAirline: 'Lufthansa / Lufthansa Cargo',
    airlineTypes: ['full_service_mainline', 'cargo_freighter', 'regional_turboprop'],
    primaryType: 'full_service_mainline',
    runways: '4 runways (up to 4,000 m)',
    terminals: 2,
    elevationM: 111,
    timezone: 'Europe/Berlin',
    officialUrl: 'https://www.frankfurt-airport.com/',
    notes: 'Europe’s leading airfreight hub and Star Alliance mainline anchor.',
    referenceFlights: [
      { flightCode: 'LH 400', airline: 'Lufthansa', origin: 'FRA', destination: 'JFK', scheduledDepLocal: '11:00', scheduledArrLocal: '13:45', aircraft: 'B747-8i', frequency: 'Daily', duration: '8h 45m', airlineType: 'full_service_mainline', terminalHint: 'T1' },
      { flightCode: 'LH 8160', airline: 'Lufthansa Cargo', origin: 'FRA', destination: 'ORD', scheduledDepLocal: '06:15', scheduledArrLocal: '08:50', aircraft: 'B777F', frequency: '5x/wk', duration: '9h 35m', airlineType: 'cargo_freighter' },
    ],
  },
  {
    id: 'eham-ams',
    name: 'Amsterdam Airport Schiphol',
    iata: 'AMS',
    icao: 'EHAM',
    city: 'Amsterdam',
    country: 'Netherlands',
    continent: 'Europe',
    lat: 52.3105,
    lng: 4.7683,
    operator: 'Royal Schiphol Group',
    primaryAirline: 'KLM / Transavia / Martinair Cargo',
    airlineTypes: ['full_service_mainline', 'low_cost_carrier', 'cargo_freighter', 'regional_turboprop'],
    primaryType: 'full_service_mainline',
    runways: '6 runways (3,800 m max)',
    terminals: 1,
    elevationM: -3,
    timezone: 'Europe/Amsterdam',
    officialUrl: 'https://www.schiphol.nl/',
    notes: 'Single-terminal megahub below sea level with major European regional & cargo traffic.',
    referenceFlights: [
      { flightCode: 'KL 641', airline: 'KLM', origin: 'AMS', destination: 'JFK', scheduledDepLocal: '13:20', scheduledArrLocal: '15:40', aircraft: 'B777-300ER', frequency: 'Daily', duration: '8h 20m', airlineType: 'full_service_mainline' },
      { flightCode: 'MP 691', airline: 'Martinair Cargo', origin: 'AMS', destination: 'NBO', scheduledDepLocal: '04:10', scheduledArrLocal: '14:25', aircraft: 'B747-400F', frequency: '3x/wk', duration: '8h 15m', airlineType: 'cargo_freighter' },
    ],
  },
  {
    id: 'lfpg-cdg',
    name: 'Paris Charles de Gaulle',
    iata: 'CDG',
    icao: 'LFPG',
    city: 'Paris',
    country: 'France',
    continent: 'Europe',
    lat: 49.0097,
    lng: 2.5479,
    operator: 'Groupe ADP',
    primaryAirline: 'Air France / FedEx Express Europe',
    airlineTypes: ['full_service_mainline', 'cargo_freighter', 'regional_turboprop'],
    primaryType: 'full_service_mainline',
    runways: '4 runways (4,215 m max)',
    terminals: 3,
    elevationM: 119,
    timezone: 'Europe/Paris',
    officialUrl: 'https://www.parisaeroport.fr/',
    notes: 'Air France global hub and FedEx European main sortation hub.',
    referenceFlights: [
      { flightCode: 'AF 006', airline: 'Air France', origin: 'CDG', destination: 'JFK', scheduledDepLocal: '14:10', scheduledArrLocal: '16:35', aircraft: 'B777-300ER', frequency: 'Daily', duration: '8h 25m', airlineType: 'full_service_mainline', terminalHint: 'T2E' },
      { flightCode: 'FX 5032', airline: 'FedEx Express', origin: 'CDG', destination: 'MEM', scheduledDepLocal: '22:45', scheduledArrLocal: '01:55+1', aircraft: 'B777F', frequency: 'Mon–Fri', duration: '10h 10m', airlineType: 'cargo_freighter' },
    ],
  },
  {
    id: 'ltfm-ist',
    name: 'Istanbul Airport',
    iata: 'IST',
    icao: 'LTFM',
    city: 'Istanbul',
    country: 'Türkiye',
    continent: 'Europe',
    lat: 41.2753,
    lng: 28.7519,
    operator: 'İGA Istanbul Airport',
    primaryAirline: 'Turkish Airlines / Turkish Cargo',
    airlineTypes: ['full_service_mainline', 'cargo_freighter'],
    primaryType: 'full_service_mainline',
    runways: '5 runways (4,100 m max)',
    terminals: 1,
    elevationM: 99,
    timezone: 'Europe/Istanbul',
    officialUrl: 'https://www.istairport.com/',
    notes: 'Serves more countries nonstop than any other airport on Earth.',
    referenceFlights: [
      { flightCode: 'TK 1', airline: 'Turkish Airlines', origin: 'IST', destination: 'JFK', scheduledDepLocal: '13:30', scheduledArrLocal: '17:20', aircraft: 'A350-900', frequency: 'Daily', duration: '10h 50m', airlineType: 'full_service_mainline' },
      { flightCode: 'TK 6520', airline: 'Turkish Cargo', origin: 'IST', destination: 'ORD', scheduledDepLocal: '09:40', scheduledArrLocal: '13:10', aircraft: 'B777F', frequency: '4x/wk', duration: '11h 30m', airlineType: 'cargo_freighter' },
    ],
  },
  {
    id: 'lszh-zrh',
    name: 'Zurich Airport',
    iata: 'ZRH',
    icao: 'LSZH',
    city: 'Zürich',
    country: 'Switzerland',
    continent: 'Europe',
    lat: 47.4647,
    lng: 8.5492,
    operator: 'Flughafen Zürich AG',
    primaryAirline: 'SWISS / Helvetic Airways',
    airlineTypes: ['full_service_mainline', 'business_charter', 'regional_turboprop'],
    primaryType: 'full_service_mainline',
    runways: '3 runways (3,700 m max)',
    terminals: 1,
    elevationM: 432,
    timezone: 'Europe/Zurich',
    officialUrl: 'https://www.flughafen-zuerich.ch/',
    notes: 'Alpine hub serving global mainline routes, WEF Davos VIP charters, and regional jets.',
    referenceFlights: [
      { flightCode: 'LX 14', airline: 'SWISS', origin: 'ZRH', destination: 'JFK', scheduledDepLocal: '13:05', scheduledArrLocal: '16:00', aircraft: 'A330-300', frequency: 'Daily', duration: '8h 55m', airlineType: 'full_service_mainline' },
      { flightCode: 'LX 160', airline: 'SWISS', origin: 'ZRH', destination: 'NRT', scheduledDepLocal: '13:00', scheduledArrLocal: '09:05+1', aircraft: 'B777-300ER', frequency: 'Daily', duration: '13h 05m', airlineType: 'full_service_mainline' },
    ],
  },
  {
    id: 'engm-osl',
    name: 'Oslo Airport Gardermoen',
    iata: 'OSL',
    icao: 'ENGM',
    city: 'Oslo',
    country: 'Norway',
    continent: 'Europe',
    lat: 60.1939,
    lng: 11.1004,
    operator: 'Avinor',
    primaryAirline: 'SAS / Norwegian / Widerøe',
    airlineTypes: ['full_service_mainline', 'low_cost_carrier', 'regional_turboprop'],
    primaryType: 'regional_turboprop',
    runways: '2 parallel (3,600 m / 2,950 m)',
    terminals: 1,
    elevationM: 208,
    timezone: 'Europe/Oslo',
    officialUrl: 'https://avinor.no/en/airport/oslo-airport/',
    notes: 'Nordic hub combining electric-aviation testing, STOL Dash-8 regional feeders, and LCC traffic.',
    referenceFlights: [
      { flightCode: 'SK 907', airline: 'SAS', origin: 'OSL', destination: 'EWR', scheduledDepLocal: '11:10', scheduledArrLocal: '13:35', aircraft: 'A330-300', frequency: 'Daily', duration: '8h 25m', airlineType: 'full_service_mainline' },
      { flightCode: 'WF 422', airline: 'Widerøe', origin: 'OSL', destination: 'BGO', scheduledDepLocal: '08:15', scheduledArrLocal: '09:10', aircraft: 'Dash 8-400', frequency: 'Hourly', duration: '55m', airlineType: 'regional_turboprop' },
    ],
  },
  {
    id: 'lemd-mad',
    name: 'Adolfo Suárez Madrid–Barajas',
    iata: 'MAD',
    icao: 'LEMD',
    city: 'Madrid',
    country: 'Spain',
    continent: 'Europe',
    lat: 40.4983,
    lng: -3.5676,
    operator: 'Aena',
    primaryAirline: 'Iberia / Air Europa / Ryanair',
    airlineTypes: ['full_service_mainline', 'low_cost_carrier'],
    primaryType: 'full_service_mainline',
    runways: '4 parallel (4,179 m max)',
    terminals: 4,
    elevationM: 610,
    timezone: 'Europe/Madrid',
    officialUrl: 'https://www.aena.es/',
    notes: 'Europe’s premier bridge to Latin America.',
    referenceFlights: [
      { flightCode: 'IB 6841', airline: 'Iberia', origin: 'MAD', destination: 'EZE', scheduledDepLocal: '23:55', scheduledArrLocal: '08:45+1', aircraft: 'A350-900', frequency: 'Daily', duration: '12h 50m', airlineType: 'full_service_mainline', terminalHint: 'T4S' },
    ],
  },

  // NORTH AMERICA
  {
    id: 'kjfk-jfk',
    name: 'John F. Kennedy International',
    iata: 'JFK',
    icao: 'KJFK',
    city: 'New York',
    country: 'United States',
    continent: 'North America',
    lat: 40.6413,
    lng: -73.7781,
    operator: 'Port Authority of NY & NJ',
    primaryAirline: 'Delta / JetBlue / American',
    airlineTypes: ['full_service_mainline', 'ultra_long_haul', 'low_cost_carrier', 'cargo_freighter'],
    primaryType: 'ultra_long_haul',
    runways: '4 runways (4,423 m max)',
    terminals: 5,
    elevationM: 4,
    timezone: 'America/New_York',
    officialUrl: 'https://www.jfkairport.com/',
    notes: 'Origin/terminus of the world’s longest scheduled nonstop flight (Singapore SQ 23/24, 15,349 km).',
    referenceFlights: [
      { flightCode: 'SQ 23', airline: 'Singapore Airlines', origin: 'JFK', destination: 'SIN', scheduledDepLocal: '22:05', scheduledArrLocal: '05:25+2', aircraft: 'A350-900ULR', frequency: 'Daily', duration: '18h 50m', airlineType: 'ultra_long_haul', terminalHint: 'T4' },
      { flightCode: 'B6 20', airline: 'JetBlue', origin: 'JFK', destination: 'LHR', scheduledDepLocal: '20:45', scheduledArrLocal: '08:50+1', aircraft: 'A321LR', frequency: 'Daily', duration: '7h 05m', airlineType: 'low_cost_carrier', terminalHint: 'T5' },
    ],
  },
  {
    id: 'kmem-mem',
    name: 'Memphis International (Cargo SuperHub)',
    iata: 'MEM',
    icao: 'KMEM',
    city: 'Memphis',
    country: 'United States',
    continent: 'North America',
    lat: 35.0424,
    lng: -89.9767,
    operator: 'Memphis-Shelby County Airport Authority',
    primaryAirline: 'FedEx Express',
    airlineTypes: ['cargo_freighter', 'regional_turboprop'],
    primaryType: 'cargo_freighter',
    runways: '4 runways (3,389 m max)',
    terminals: 1,
    elevationM: 104,
    timezone: 'America/Chicago',
    officialUrl: 'https://flymemphis.com/',
    notes: 'Global headquarters & overnight sortation superhub for FedEx Express freighter fleet.',
    referenceFlights: [
      { flightCode: 'FX 2', airline: 'FedEx Express', origin: 'MEM', destination: 'CDG', scheduledDepLocal: '19:45', scheduledArrLocal: '09:30+1', aircraft: 'B777F', frequency: 'Mon–Fri', duration: '8h 45m', airlineType: 'cargo_freighter' },
      { flightCode: 'FX 18', airline: 'FedEx Express', origin: 'MEM', destination: 'ANC', scheduledDepLocal: '04:00', scheduledArrLocal: '08:15', aircraft: 'B777F', frequency: 'Daily', duration: '7h 15m', airlineType: 'cargo_freighter' },
    ],
  },
  {
    id: 'kteb-teb',
    name: 'Teterboro Airport (Business Aviation)',
    iata: 'TEB',
    icao: 'KTEB',
    city: 'New York / Teterboro, NJ',
    country: 'United States',
    continent: 'North America',
    lat: 40.8501,
    lng: -74.0608,
    operator: 'Port Authority of NY & NJ',
    primaryAirline: 'NetJets / Flexjet / Private FBOs',
    airlineTypes: ['business_charter', 'general_training'],
    primaryType: 'business_charter',
    runways: '2 runways (2,134 m / 1,833 m)',
    terminals: 0,
    elevationM: 3,
    timezone: 'America/New_York',
    officialUrl: 'https://www.teb.com/',
    notes: 'Busiest private/corporate business jet airport serving Manhattan (no scheduled airlines).',
    referenceFlights: [
      { flightCode: 'EJA 650', airline: 'NetJets', origin: 'TEB', destination: 'OPF (Miami)', scheduledDepLocal: '08:30', scheduledArrLocal: '11:30', aircraft: 'Citation Longitude', frequency: 'Daily charter', duration: '3h 00m', airlineType: 'business_charter' },
      { flightCode: 'LXJ 542', airline: 'Flexjet', origin: 'TEB', destination: 'VNY (LA)', scheduledDepLocal: '10:00', scheduledArrLocal: '12:55', aircraft: 'Global 6500', frequency: 'Daily charter', duration: '5h 55m', airlineType: 'business_charter' },
    ],
  },
  {
    id: 'kjrb-jrb',
    name: 'Downtown Manhattan Heliport',
    iata: 'JRB',
    icao: 'KJRB',
    city: 'New York City',
    country: 'United States',
    continent: 'North America',
    lat: 40.7012,
    lng: -74.009,
    operator: 'NYCEDC',
    primaryAirline: 'Blade / Executive Helicopter Shuttles',
    airlineTypes: ['helicopter_evtol'],
    primaryType: 'helicopter_evtol',
    runways: '1 Pier 6 East River helipad',
    terminals: 1,
    elevationM: 2,
    timezone: 'America/New_York',
    officialUrl: 'https://www.downtownmanhattanheliport.com/',
    notes: 'Flagship urban vertical-lift commuter hub linking Lower Manhattan to JFK, EWR & LGA.',
    referenceFlights: [
      { flightCode: 'BLD 01', airline: 'Blade Air Mobility', origin: 'JRB', destination: 'KJFK', scheduledDepLocal: '08:00', scheduledArrLocal: '08:07', aircraft: 'Bell 407', frequency: 'Frequent daily', duration: '7m', airlineType: 'helicopter_evtol' },
    ],
  },
  {
    id: 'kadw-adw',
    name: 'Joint Base Andrews (State / Airlift)',
    iata: 'ADW',
    icao: 'KADW',
    city: 'Washington, D.C. / Maryland',
    country: 'United States',
    continent: 'North America',
    lat: 38.8108,
    lng: -76.867,
    operator: 'U.S. Air Force (89th Airlift Wing)',
    primaryAirline: 'USAF Special Air Mission (VIP)',
    airlineTypes: ['military_state'],
    primaryType: 'military_state',
    runways: '2 parallel (3,444 m / 2,973 m)',
    terminals: 0,
    elevationM: 85,
    timezone: 'America/New_York',
    officialUrl: 'https://www.jba.af.mil/',
    notes: 'Primary U.S. head-of-state, cabinet & strategic military airlift base (VC-25A, C-32A, C-40).',
    referenceFlights: [
      { flightCode: 'SAM / AF1', airline: '89th Airlift Wing (Ref)', origin: 'KADW', destination: 'Diplomatic Mission', scheduledDepLocal: 'Variable', scheduledArrLocal: 'Variable', aircraft: 'VC-25A / C-32A', frequency: 'Tasked', duration: 'Varies', airlineType: 'military_state' },
    ],
  },
  {
    id: 'panc-anc',
    name: 'Ted Stevens Anchorage International',
    iata: 'ANC',
    icao: 'PANC',
    city: 'Anchorage, Alaska',
    country: 'United States',
    continent: 'North America',
    lat: 61.1743,
    lng: -149.998,
    operator: 'Alaska DOT&PF',
    primaryAirline: 'UPS / FedEx / Atlas / Polar / Alaska Air',
    airlineTypes: ['cargo_freighter', 'seaplane_bush', 'full_service_mainline'],
    primaryType: 'cargo_freighter',
    runways: '3 runways (3,780 m max) + Lake Hood Seaplane Base',
    terminals: 2,
    elevationM: 46,
    timezone: 'America/Anchorage',
    officialUrl: 'https://dot.alaska.gov/anc/',
    notes: 'Global transpacific air-cargo tech-stop crossroads adjacent to world’s busiest seaplane base (Lake Hood).',
    referenceFlights: [
      { flightCode: '5X 61', airline: 'UPS Airlines', origin: 'ICN', destination: 'ANC → SDF', scheduledDepLocal: '01:20', scheduledArrLocal: '03:05', aircraft: 'B747-8F', frequency: 'Daily', duration: '8h 45m', airlineType: 'cargo_freighter' },
      { flightCode: 'AS 92', airline: 'Alaska Airlines', origin: 'ANC', destination: 'SEA', scheduledDepLocal: '07:00', scheduledArrLocal: '11:25', aircraft: 'B737-9 MAX', frequency: 'Hourly', duration: '3h 25m', airlineType: 'full_service_mainline' },
    ],
  },
  {
    id: 'cyhc-cxh',
    name: 'Vancouver Harbour Flight Centre',
    iata: 'CXH',
    icao: 'CYHC',
    city: 'Vancouver',
    country: 'Canada',
    continent: 'North America',
    lat: 49.2894,
    lng: -123.1125,
    operator: 'Harbour Air',
    primaryAirline: 'Harbour Air Seaplanes',
    airlineTypes: ['seaplane_bush', 'regional_turboprop'],
    primaryType: 'seaplane_bush',
    runways: 'Water aerodrome (Coal Harbour)',
    terminals: 1,
    elevationM: 0,
    timezone: 'America/Vancouver',
    officialUrl: 'https://www.harbourair.com/',
    notes: 'North America’s largest all-seaplane scheduled commuter network & electric floatplane testbed.',
    referenceFlights: [
      { flightCode: 'YB 205', airline: 'Harbour Air', origin: 'CXH', destination: 'YWH (Victoria)', scheduledDepLocal: '08:00', scheduledArrLocal: '08:35', aircraft: 'DHC-3T Otter', frequency: 'Half-hourly', duration: '35m', airlineType: 'seaplane_bush' },
    ],
  },
  {
    id: 'kdab-dab',
    name: 'Daytona Beach International (Flight Training)',
    iata: 'DAB',
    icao: 'KDAB',
    city: 'Daytona Beach, Florida',
    country: 'United States',
    continent: 'North America',
    lat: 29.1799,
    lng: -81.0581,
    operator: 'Volusia County',
    primaryAirline: 'Embry-Riddle Training / Delta / American',
    airlineTypes: ['general_training', 'regional_turboprop'],
    primaryType: 'general_training',
    runways: '3 runways (3,200 m max)',
    terminals: 1,
    elevationM: 10,
    timezone: 'America/New_York',
    officialUrl: 'https://www.flydaytonafirst.com/',
    notes: 'High-density commercial aviation flight-training hub alongside regional passenger gates.',
    referenceFlights: [
      { flightCode: 'ERU-TRN', airline: 'Flight Training Ops', origin: 'DAB', destination: 'Practice Area', scheduledDepLocal: 'Continuous', scheduledArrLocal: 'Continuous', aircraft: 'Cessna 172S / DA42', frequency: 'Day & Night', duration: '1h 30m', airlineType: 'general_training' },
    ],
  },
  {
    id: 'kord-ord',
    name: 'Chicago O’Hare International',
    iata: 'ORD',
    icao: 'KORD',
    city: 'Chicago',
    country: 'United States',
    continent: 'North America',
    lat: 41.9742,
    lng: -87.9073,
    operator: 'Chicago Dept. of Aviation',
    primaryAirline: 'United / American',
    airlineTypes: ['full_service_mainline', 'regional_turboprop', 'cargo_freighter'],
    primaryType: 'full_service_mainline',
    runways: '8 runways (3,962 m max)',
    terminals: 4,
    elevationM: 205,
    timezone: 'America/Chicago',
    officialUrl: 'https://www.flychicago.com/ohare/',
    notes: 'Highest runway count & major dual-hub connector for North American regional jets.',
    referenceFlights: [
      { flightCode: 'UA 907', airline: 'United Airlines', origin: 'ORD', destination: 'FRA', scheduledDepLocal: '16:50', scheduledArrLocal: '08:15+1', aircraft: 'B787-10', frequency: 'Daily', duration: '8h 25m', airlineType: 'full_service_mainline' },
    ],
  },
  {
    id: 'klax-lax',
    name: 'Los Angeles International',
    iata: 'LAX',
    icao: 'KLAX',
    city: 'Los Angeles',
    country: 'United States',
    continent: 'North America',
    lat: 33.9416,
    lng: -118.4085,
    operator: 'Los Angeles World Airports',
    primaryAirline: 'Delta / United / American / Southwest',
    airlineTypes: ['full_service_mainline', 'ultra_long_haul', 'low_cost_carrier', 'cargo_freighter'],
    primaryType: 'full_service_mainline',
    runways: '4 parallel (3,939 m max)',
    terminals: 9,
    elevationM: 38,
    timezone: 'America/Los_Angeles',
    officialUrl: 'https://www.flylax.com/',
    notes: 'Primary U.S. West Coast transpacific passenger and cargo gateway.',
    referenceFlights: [
      { flightCode: 'QF 12', airline: 'Qantas', origin: 'LAX', destination: 'SYD', scheduledDepLocal: '22:30', scheduledArrLocal: '08:25+2', aircraft: 'A380-800', frequency: 'Daily', duration: '14h 55m', airlineType: 'ultra_long_haul' },
    ],
  },

  // ASIA & MIDDLE EAST
  {
    id: 'omdb-dxb',
    name: 'Dubai International Airport',
    iata: 'DXB',
    icao: 'OMDB',
    city: 'Dubai',
    country: 'United Arab Emirates',
    continent: 'Asia',
    lat: 25.2532,
    lng: 55.3657,
    operator: 'Dubai Airports',
    primaryAirline: 'Emirates / flydubai',
    airlineTypes: ['full_service_mainline', 'ultra_long_haul', 'low_cost_carrier'],
    primaryType: 'ultra_long_haul',
    runways: '2 parallel (4,447 m / 4,000 m)',
    terminals: 3,
    elevationM: 19,
    timezone: 'Asia/Dubai',
    officialUrl: 'https://www.dubaiairports.ae/',
    notes: 'World’s #1 airport by international passenger traffic and home to the largest A380 fleet.',
    referenceFlights: [
      { flightCode: 'EK 201', airline: 'Emirates', origin: 'DXB', destination: 'JFK', scheduledDepLocal: '08:30', scheduledArrLocal: '14:25', aircraft: 'A380-800', frequency: 'Daily', duration: '13h 55m', airlineType: 'ultra_long_haul', terminalHint: 'T3' },
      { flightCode: 'EK 448', airline: 'Emirates', origin: 'DXB', destination: 'AKL', scheduledDepLocal: '10:05', scheduledArrLocal: '11:20+1', aircraft: 'A380-800', frequency: 'Daily', duration: '16h 15m', airlineType: 'ultra_long_haul', terminalHint: 'T3' },
    ],
  },
  {
    id: 'othh-doh',
    name: 'Hamad International Airport',
    iata: 'DOH',
    icao: 'OTHH',
    city: 'Doha',
    country: 'Qatar',
    continent: 'Asia',
    lat: 25.2731,
    lng: 51.6081,
    operator: 'MATAR',
    primaryAirline: 'Qatar Airways / Qatar Cargo',
    airlineTypes: ['full_service_mainline', 'ultra_long_haul', 'cargo_freighter'],
    primaryType: 'full_service_mainline',
    runways: '2 parallel (4,850 m / 4,250 m)',
    terminals: 1,
    elevationM: 4,
    timezone: 'Asia/Qatar',
    officialUrl: 'https://dohahamadairport.com/',
    notes: 'Ultra-long-haul hub connecting Americas, Europe, Africa, and Asia-Pacific with major cargo hub.',
    referenceFlights: [
      { flightCode: 'QR 920', airline: 'Qatar Airways', origin: 'DOH', destination: 'AKL', scheduledDepLocal: '01:50', scheduledArrLocal: '02:45+1', aircraft: 'A350-1000', frequency: 'Daily', duration: '16h 55m', airlineType: 'ultra_long_haul' },
    ],
  },
  {
    id: 'vidp-del',
    name: 'Indira Gandhi International Airport',
    iata: 'DEL',
    icao: 'VIDP',
    city: 'New Delhi',
    country: 'India',
    continent: 'Asia',
    lat: 28.5562,
    lng: 77.1,
    operator: 'DIAL (GMR Group)',
    primaryAirline: 'IndiGo / Air India / Akasa',
    airlineTypes: ['full_service_mainline', 'low_cost_carrier', 'cargo_freighter', 'ultra_long_haul'],
    primaryType: 'low_cost_carrier',
    runways: '4 runways (4,430 m max)',
    terminals: 3,
    elevationM: 237,
    timezone: 'Asia/Kolkata',
    officialUrl: 'https://www.newdelhiairport.in/',
    notes: 'South Asia’s busiest airport and massive domestic LCC + ultra-long-haul hub.',
    referenceFlights: [
      { flightCode: 'AI 101', airline: 'Air India', origin: 'DEL', destination: 'JFK', scheduledDepLocal: '01:30', scheduledArrLocal: '07:55', aircraft: 'A350-900', frequency: 'Daily', duration: '15h 55m', airlineType: 'ultra_long_haul', terminalHint: 'T3' },
      { flightCode: '6E 171', airline: 'IndiGo', origin: 'DEL', destination: 'BOM', scheduledDepLocal: '06:00', scheduledArrLocal: '08:15', aircraft: 'A321neo', frequency: 'Every 30m', duration: '2h 15m', airlineType: 'low_cost_carrier', terminalHint: 'T1/T2' },
    ],
  },
  {
    id: 'vabb-bom',
    name: 'Chhatrapati Shivaji Maharaj Intl',
    iata: 'BOM',
    icao: 'VABB',
    city: 'Mumbai',
    country: 'India',
    continent: 'Asia',
    lat: 19.0896,
    lng: 72.8656,
    operator: 'MIAL',
    primaryAirline: 'Air India / IndiGo / Akasa Air',
    airlineTypes: ['full_service_mainline', 'low_cost_carrier', 'business_charter'],
    primaryType: 'full_service_mainline',
    runways: '2 crossing runways (3,660 m max)',
    terminals: 2,
    elevationM: 12,
    timezone: 'Asia/Kolkata',
    officialUrl: 'https://csmia.adaniairports.com/',
    notes: 'World’s busiest single-runway-in-use commercial airport with dense business jet traffic.',
    referenceFlights: [
      { flightCode: 'AI 131', airline: 'Air India', origin: 'BOM', destination: 'LHR', scheduledDepLocal: '06:25', scheduledArrLocal: '11:30', aircraft: 'B777-300ER', frequency: 'Daily', duration: '9h 35m', airlineType: 'full_service_mainline', terminalHint: 'T2' },
    ],
  },
  {
    id: 'wsss-sin',
    name: 'Singapore Changi Airport',
    iata: 'SIN',
    icao: 'WSSS',
    city: 'Singapore',
    country: 'Singapore',
    continent: 'Asia',
    lat: 1.3644,
    lng: 103.9915,
    operator: 'Changi Airport Group',
    primaryAirline: 'Singapore Airlines / Scoot',
    airlineTypes: ['full_service_mainline', 'ultra_long_haul', 'low_cost_carrier', 'cargo_freighter'],
    primaryType: 'ultra_long_haul',
    runways: '3 runways (4,000 m)',
    terminals: 4,
    elevationM: 7,
    timezone: 'Asia/Singapore',
    officialUrl: 'https://www.changiairport.com/',
    notes: 'Flagship Southeast Asian hub running the world’s longest commercial nonstop route (SIN–JFK).',
    referenceFlights: [
      { flightCode: 'SQ 24', airline: 'Singapore Airlines', origin: 'SIN', destination: 'JFK', scheduledDepLocal: '12:10', scheduledArrLocal: '18:50', aircraft: 'A350-900ULR', frequency: 'Daily', duration: '18h 40m', airlineType: 'ultra_long_haul', terminalHint: 'T3' },
      { flightCode: 'TR 898', airline: 'Scoot', origin: 'SIN', destination: 'NRT', scheduledDepLocal: '01:05', scheduledArrLocal: '09:05', aircraft: 'B787-9', frequency: 'Daily', duration: '7h 00m', airlineType: 'low_cost_carrier', terminalHint: 'T1' },
    ],
  },
  {
    id: 'vhhh-hkg',
    name: 'Hong Kong International Airport',
    iata: 'HKG',
    icao: 'VHHH',
    city: 'Hong Kong',
    country: 'China',
    continent: 'Asia',
    lat: 22.308,
    lng: 113.9185,
    operator: 'Airport Authority Hong Kong',
    primaryAirline: 'Cathay Pacific / Air Hong Kong',
    airlineTypes: ['cargo_freighter', 'full_service_mainline', 'ultra_long_haul'],
    primaryType: 'cargo_freighter',
    runways: '3 parallel (3,800 m)',
    terminals: 2,
    elevationM: 9,
    timezone: 'Asia/Hong_Kong',
    officialUrl: 'https://www.hongkongairport.com/',
    notes: 'World’s #1 busiest international cargo airport by tonnage.',
    referenceFlights: [
      { flightCode: 'CX 840', airline: 'Cathay Pacific', origin: 'HKG', destination: 'JFK', scheduledDepLocal: '16:15', scheduledArrLocal: '20:10', aircraft: 'A350-1000', frequency: 'Daily', duration: '15h 55m', airlineType: 'ultra_long_haul' },
      { flightCode: 'CX 062', airline: 'Cathay Cargo', origin: 'HKG', destination: 'ANC', scheduledDepLocal: '02:05', scheduledArrLocal: '19:00-1', aircraft: 'B747-8F', frequency: 'Daily', duration: '9h 55m', airlineType: 'cargo_freighter' },
    ],
  },
  {
    id: 'rjtt-hnd',
    name: 'Tokyo Haneda Airport',
    iata: 'HND',
    icao: 'RJTT',
    city: 'Tokyo',
    country: 'Japan',
    continent: 'Asia',
    lat: 35.5494,
    lng: 139.7798,
    operator: 'Japan Airport Terminal Co.',
    primaryAirline: 'ANA / Japan Airlines',
    airlineTypes: ['full_service_mainline', 'regional_turboprop'],
    primaryType: 'full_service_mainline',
    runways: '4 runways (3,360 m max)',
    terminals: 3,
    elevationM: 11,
    timezone: 'Asia/Tokyo',
    officialUrl: 'https://tokyo-haneda.com/',
    notes: 'Primary Tokyo Bay hub serving high-density domestic widebodies and global intercontinental flights.',
    referenceFlights: [
      { flightCode: 'NH 110', airline: 'ANA', origin: 'HND', destination: 'JFK', scheduledDepLocal: '11:05', scheduledArrLocal: '11:10', aircraft: 'B777-300ER', frequency: 'Daily', duration: '13h 05m', airlineType: 'full_service_mainline', terminalHint: 'T3' },
      { flightCode: 'JL 43', airline: 'Japan Airlines', origin: 'HND', destination: 'LHR', scheduledDepLocal: '09:50', scheduledArrLocal: '15:50', aircraft: 'A350-1000', frequency: 'Daily', duration: '14h 00m', airlineType: 'ultra_long_haul', terminalHint: 'T3' },
    ],
  },
  {
    id: 'vrmm-mle',
    name: 'Velana International (Seaplane Hub)',
    iata: 'MLE',
    icao: 'VRMM',
    city: 'Malé',
    country: 'Maldives',
    continent: 'Asia',
    lat: 4.1918,
    lng: 73.5291,
    operator: 'MACL',
    primaryAirline: 'Trans Maldivian Airways (TMA)',
    airlineTypes: ['seaplane_bush', 'full_service_mainline'],
    primaryType: 'seaplane_bush',
    runways: '1 runway (3,400 m) + Noovilu Seaplane Terminal',
    terminals: 2,
    elevationM: 2,
    timezone: 'Indian/Maldives',
    officialUrl: 'https://www.macl.aero/',
    notes: 'Home to the world’s largest commercial floatplane fleet (60+ DHC-6 Twin Otters).',
    referenceFlights: [
      { flightCode: 'TMA-AT', airline: 'Trans Maldivian', origin: 'MLE Water', destination: 'Outer Atolls', scheduledDepLocal: '06:00–17:00', scheduledArrLocal: 'Daylight ops', aircraft: 'DHC-6-300 Twin Otter', frequency: '400+/day', duration: '20–60m', airlineType: 'seaplane_bush' },
    ],
  },
  {
    id: 'vnlk-lua',
    name: 'Tenzing–Hillary Airport (Lukla STOL)',
    iata: 'LUA',
    icao: 'VNLK',
    city: 'Lukla (Everest Gateway)',
    country: 'Nepal',
    continent: 'Asia',
    lat: 27.6878,
    lng: 86.7314,
    operator: 'CAAN',
    primaryAirline: 'Tara Air / Summit Air / Sita Air',
    airlineTypes: ['seaplane_bush', 'helicopter_evtol'],
    primaryType: 'seaplane_bush',
    runways: '1 sloped STOL strip (527 m, 11.7% grade)',
    terminals: 1,
    elevationM: 2845,
    timezone: 'Asia/Kathmandu',
    officialUrl: 'https://caanepal.gov.np/',
    notes: 'Iconic high-altitude Himalayan STOL bush airfield and Everest helicopter rescue staging hub.',
    referenceFlights: [
      { flightCode: 'TB 301', airline: 'Tara Air', origin: 'Ramechhap / KTM', destination: 'LUA', scheduledDepLocal: '06:30', scheduledArrLocal: '07:05', aircraft: 'DHC-6 Twin Otter', frequency: 'Weather-permitting', duration: '35m', airlineType: 'seaplane_bush' },
    ],
  },

  // OCEANIA, AFRICA & SOUTH AMERICA
  {
    id: 'yssy-syd',
    name: 'Sydney Kingsford Smith Airport',
    iata: 'SYD',
    icao: 'YSSY',
    city: 'Sydney',
    country: 'Australia',
    continent: 'Oceania',
    lat: -33.9399,
    lng: 151.1753,
    operator: 'Sydney Airport Corporation',
    primaryAirline: 'Qantas / Virgin Australia / Jetstar',
    airlineTypes: ['full_service_mainline', 'ultra_long_haul', 'low_cost_carrier', 'regional_turboprop'],
    primaryType: 'ultra_long_haul',
    runways: '3 runways (3,962 m max)',
    terminals: 3,
    elevationM: 6,
    timezone: 'Australia/Sydney',
    officialUrl: 'https://www.sydneyairport.com.au/',
    notes: 'Australia’s premier international gateway and Project Sunrise ultra-long-haul base.',
    referenceFlights: [
      { flightCode: 'QF 7', airline: 'Qantas', origin: 'SYD', destination: 'DFW', scheduledDepLocal: '13:35', scheduledArrLocal: '13:45', aircraft: 'A380-800', frequency: 'Daily', duration: '15h 10m', airlineType: 'ultra_long_haul', terminalHint: 'T1' },
    ],
  },
  {
    id: 'faor-jnb',
    name: 'O. R. Tambo International Airport',
    iata: 'JNB',
    icao: 'FAOR',
    city: 'Johannesburg',
    country: 'South Africa',
    continent: 'Africa',
    lat: -26.1367,
    lng: 28.2411,
    operator: 'ACSA',
    primaryAirline: 'South African Airways / Airlink / FlySafair',
    airlineTypes: ['full_service_mainline', 'regional_turboprop', 'low_cost_carrier', 'cargo_freighter'],
    primaryType: 'full_service_mainline',
    runways: '2 parallel (4,418 m / 3,400 m)',
    terminals: 2,
    elevationM: 1694,
    timezone: 'Africa/Johannesburg',
    officialUrl: 'https://www.airports.co.za/',
    notes: 'High-elevation "hot-and-high" Southern African mainline & regional hub.',
    referenceFlights: [
      { flightCode: 'UA 187', airline: 'United Airlines', origin: 'JNB', destination: 'EWR', scheduledDepLocal: '20:15', scheduledArrLocal: '05:50+1', aircraft: 'B787-9', frequency: 'Daily', duration: '16h 35m', airlineType: 'ultra_long_haul' },
    ],
  },
  {
    id: 'sbgr-gru',
    name: 'São Paulo/Guarulhos International',
    iata: 'GRU',
    icao: 'SBGR',
    city: 'São Paulo',
    country: 'Brazil',
    continent: 'South America',
    lat: -23.4356,
    lng: -46.4731,
    operator: 'GRU Airport',
    primaryAirline: 'LATAM Brasil / GOL / Azul',
    airlineTypes: ['full_service_mainline', 'low_cost_carrier', 'cargo_freighter'],
    primaryType: 'full_service_mainline',
    runways: '2 parallel (3,700 m / 3,000 m)',
    terminals: 3,
    elevationM: 750,
    timezone: 'America/Sao_Paulo',
    officialUrl: 'https://www.gru.com.br/',
    notes: 'South America’s busiest passenger and cargo aviation hub.',
    referenceFlights: [
      { flightCode: 'LA 8084', airline: 'LATAM Brasil', origin: 'GRU', destination: 'LHR', scheduledDepLocal: '23:55', scheduledArrLocal: '15:10+1', aircraft: 'B777-300ER', frequency: 'Daily', duration: '11h 15m', airlineType: 'full_service_mainline', terminalHint: 'T3' },
    ],
  },
];

export const WORLD_AIRLINE_HUB_BY_ID: Record<string, WorldAirlineHub> = Object.fromEntries(
  WORLD_AIRLINE_HUBS.map((h) => [h.id, h])
);
