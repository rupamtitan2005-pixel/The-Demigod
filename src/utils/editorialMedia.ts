export interface EditorialPhoto {
  src: string;
  alt: string;
  category: string;
  caption: string;
  credit: string;
  regionHint?: string;
  queryHint?: string;
}

export const EDITORIAL_PHOTOS = {
  geopoliticsWire: {
    src: '/assets/editorial/news_geopolitics_wire.jpg',
    alt: 'Diplomatic briefing hall and international press gallery',
    category: 'Diplomatic Wire',
    caption: 'International summit press gallery & policy briefings',
    credit: 'Meridian Documentary Archive',
    regionHint: 'Global',
    queryHint: 'diplomatic summit sanctions treaty bilateral talks',
  },
  cyberFusion: {
    src: '/assets/editorial/intel_cyber_fusion.jpg',
    alt: 'Strategic intelligence operations room overlooking a world map display',
    category: 'Cyber & Operations',
    caption: 'Multi-source infrastructure, cyber advisories & fusion desk',
    credit: 'Meridian Documentary Archive',
    regionHint: 'Global',
    queryHint: 'cybersecurity infrastructure vulnerability satellite communications',
  },
  maritimeChokepoint: {
    src: '/assets/editorial/intel_maritime_chokepoint.jpg',
    alt: 'Container vessels transiting a narrow coastal maritime strait at dawn',
    category: 'Maritime & Trade',
    caption: 'Strategic shipping lanes, port throughput & chokepoint traffic',
    credit: 'Meridian Documentary Archive',
    regionHint: 'Indo-Pacific',
    queryHint: 'maritime strait shipping corridor port congestion trade route',
  },
  indoPacificAerial: {
    src: '/assets/editorial/country_indopacific_aerial.jpg',
    alt: 'Aerial view of an Indo-Pacific deep-water port, rail corridor, and coastal skyline',
    category: 'Indo-Pacific Corridor',
    caption: 'Coastal logistics hub, intermodal rail & urban industrial belt',
    credit: 'Meridian Documentary Archive',
    regionHint: 'Asia-Pacific',
    queryHint: 'Indo-Pacific port infrastructure rail manufacturing supply chain',
  },
  europeIndustrial: {
    src: '/assets/editorial/country_europe_industrial.jpg',
    alt: 'Northern European port terminal with offshore wind turbines and rail viaduct',
    category: 'Euro-Atlantic',
    caption: 'Grid transition, offshore energy & continental rail networks',
    credit: 'Meridian Documentary Archive',
    regionHint: 'Europe',
    queryHint: 'Europe industrial policy energy transition rail corridor NATO EU',
  },
  middleEastEnergy: {
    src: '/assets/editorial/country_energy_middleeast.jpg',
    alt: 'Coastal LNG export terminal alongside utility-scale solar arrays and desert highway',
    category: 'Energy & MENA',
    caption: 'Hydrocarbon export terminals, solar buildout & desert transit',
    credit: 'Meridian Documentary Archive',
    regionHint: 'Middle East',
    queryHint: 'Middle East LNG oil pipeline energy security Red Sea Gulf',
  },
} satisfies Record<string, EditorialPhoto>;

export const LIVE_NEWS_TOPIC_DECK: EditorialPhoto[] = [
  EDITORIAL_PHOTOS.geopoliticsWire,
  EDITORIAL_PHOTOS.maritimeChokepoint,
  EDITORIAL_PHOTOS.cyberFusion,
];

export const INTEL_DOMAIN_DECK: EditorialPhoto[] = [
  EDITORIAL_PHOTOS.cyberFusion,
  EDITORIAL_PHOTOS.maritimeChokepoint,
  EDITORIAL_PHOTOS.geopoliticsWire,
];

function includesAny(haystack: string, keywords: string[]): boolean {
  return keywords.some((kw) => haystack.includes(kw));
}

/**
 * Selects a documentary regional photograph matching a country profile's
 * geography, maritime profile, or name.
 */
export function getCountryEditorialImage(country: {
  name: string;
  region: string;
  isoCode: string;
}): EditorialPhoto {
  const hay = `${country.name} ${country.region} ${country.isoCode}`.toLowerCase();

  if (
    includesAny(hay, [
      'middle east',
      'mena',
      'gulf',
      'arabia',
      'saudi',
      'uae',
      'emirates',
      'qatar',
      'oman',
      'kuwait',
      'iran',
      'iraq',
      'israel',
      'jordan',
      'egypt',
      'morocco',
      'algeria',
      'nigeria',
      'libya',
      'africa',
      'sahel',
      'kenya',
      'ethiopia',
      'angola',
      'kazakh',
      'uzbek',
      'central asia',
      'bahrain',
      'yemen',
      'syria',
    ])
  ) {
    return EDITORIAL_PHOTOS.middleEastEnergy;
  }

  if (
    includesAny(hay, [
      'singapore',
      'panama',
      'suez',
      'malacca',
      'taiwan',
      'sri lanka',
      'philippines',
      'indonesia',
      'malaysia',
      'djibouti',
      'cyprus',
      'malta',
      'new zealand',
      'mauritius',
      'iceland',
    ])
  ) {
    return EDITORIAL_PHOTOS.maritimeChokepoint;
  }

  if (
    includesAny(hay, [
      'europe',
      'eu',
      'nordic',
      'baltic',
      'germany',
      'france',
      'united kingdom',
      'uk',
      'gbr',
      'poland',
      'netherlands',
      'belgium',
      'spain',
      'italy',
      'sweden',
      'norway',
      'finland',
      'denmark',
      'ukraine',
      'turkey',
      'turkiye',
      'greece',
      'switzerland',
      'austria',
      'czech',
      'romania',
      'canada',
      'united states',
      'usa',
      'north america',
      'americas',
      'atlantic',
    ])
  ) {
    return EDITORIAL_PHOTOS.europeIndustrial;
  }

  if (
    includesAny(hay, [
      'asia',
      'pacific',
      'india',
      'china',
      'japan',
      'korea',
      'vietnam',
      'thailand',
      'australia',
      'pakistan',
      'bangladesh',
      'myanmar',
      'brazil',
      'mexico',
      'chile',
      'argentina',
      'colombia',
      'peru',
    ])
  ) {
    return EDITORIAL_PHOTOS.indoPacificAerial;
  }

  return EDITORIAL_PHOTOS.geopoliticsWire;
}

/**
 * Selects a documentary topic photograph matching a news query, headline, or region.
 */
export function getNewsTopicImage(topic: string, region?: string): EditorialPhoto {
  const hay = `${topic} ${region || ''}`.toLowerCase();

  if (
    includesAny(hay, [
      'cyber',
      'hack',
      'ransomware',
      'kev',
      'cisa',
      'space',
      'satellite',
      'ai',
      'semiconductor',
      'chip',
      'cable',
      'telecom',
      'network',
      'infra',
      'tech',
      'espionage',
      'sigint',
      'intel',
      'grid',
      'radar',
      'drone',
      'electronic',
    ])
  ) {
    return EDITORIAL_PHOTOS.cyberFusion;
  }

  if (
    includesAny(hay, [
      'maritime',
      'shipping',
      'vessel',
      'ship',
      'strait',
      'canal',
      'port',
      'hormuz',
      'malacca',
      'red sea',
      'bab el-mandeb',
      'suez',
      'panama',
      'navy',
      'naval',
      'submarine',
      'fleet',
      'trade',
      'cargo',
      'freight',
      'chokepoint',
      'supply chain',
      'corridor',
    ])
  ) {
    return EDITORIAL_PHOTOS.maritimeChokepoint;
  }

  if (
    includesAny(hay, [
      'lng',
      'oil',
      'opec',
      'gas',
      'pipeline',
      'solar',
      'middle east',
      'gulf',
      'saudi',
      'iran',
      'israel',
      'iraq',
      'qatar',
      'uae',
      'yemen',
      'africa',
      'egypt',
      'energy',
      'fuel',
      'refinery',
      'desert',
    ])
  ) {
    return EDITORIAL_PHOTOS.middleEastEnergy;
  }

  if (
    includesAny(hay, [
      'europe',
      'nato',
      'eu',
      'brussels',
      'germany',
      'france',
      'uk',
      'britain',
      'poland',
      'baltic',
      'nordic',
      'ukraine',
      'wind',
      'industrial',
      'arctic',
      'atlantic',
    ])
  ) {
    return EDITORIAL_PHOTOS.europeIndustrial;
  }

  if (
    includesAny(hay, [
      'asia',
      'indo-pacific',
      'pacific',
      'india',
      'china',
      'japan',
      'korea',
      'taiwan',
      'south china sea',
      'asean',
      'quad',
      'rail',
      'manufacturing',
      'australia',
      'vietnam',
    ])
  ) {
    return EDITORIAL_PHOTOS.indoPacificAerial;
  }

  return EDITORIAL_PHOTOS.geopoliticsWire;
}
