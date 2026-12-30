import rawCountries from './worldCountriesData.json';

export interface WorldCountryRecord {
  iso2: string;
  iso3: string;
  ccn3: string;
  cioc: string;
  name: string;
  officialName: string;
  nativeNames: string[];
  flag: string;
  capital: string;
  capitalLat: number | null;
  capitalLng: number | null;
  lat: number;
  lng: number;
  region: string;
  subregion: string;
  unRegionalGroup: string;
  areaKm2: number;
  landlocked: boolean;
  independent: boolean;
  unMember: boolean;
  status: string;
  borders: string[];
  currencies: string[];
  languages: string[];
  dialCodes: string[];
  tld: string[];
  demonym: string;
  incomeLevel: string;
  lendingType: string;
}

export const WORLD_COUNTRIES: WorldCountryRecord[] = rawCountries as WorldCountryRecord[];

export const WORLD_COUNTRY_BY_ISO3: Map<string, WorldCountryRecord> = new Map(
  WORLD_COUNTRIES.map((c) => [c.iso3.toUpperCase(), c])
);

export function getWorldCountryByIso3(iso3: string): WorldCountryRecord | undefined {
  return WORLD_COUNTRY_BY_ISO3.get(iso3.trim().toUpperCase());
}

export interface LiveCountryMacroStats {
  iso3: string;
  fetchedAt: string;
  source: string;
  gdpUsd: { value: number; year: string } | null;
  gdpPerCapitaUsd: { value: number; year: string } | null;
  population: { value: number; year: string } | null;
  lifeExpectancyYrs: { value: number; year: string } | null;
  inflationPct: { value: number; year: string } | null;
  internetUsersPct: { value: number; year: string } | null;
  electricityAccessPct: { value: number; year: string } | null;
  unemploymentPct: { value: number; year: string } | null;
  literacyPct: { value: number; year: string } | null;
}
