import { tr } from "./locale";
import { germanKinds, kindLabel } from "./kinds";
import type { City } from "./city";

export const categories = {
  swim: { label: "Swim & ice", german: "Schwimmen & Eis", color: "#4cc9f0", words: "schwimmen baden wasser eis" },
  fitness: { label: "Gyms", german: "Fitnessstudios", color: "#ff6bed", words: "fitness sport training" },
  sport: { label: "Sports", german: "Sport", color: "#ff9f43", words: "sport sportplatz verein" },
  play: { label: "Parks & play", german: "Parks & Spielplätze", color: "#6ddf7c", words: "kinder" },
  food: { label: "Food & drink", german: "Essen & Trinken", color: "#ffd166", words: "essen trinken gastronomie" },
  grocery: { label: "Groceries", german: "Lebensmittel", color: "#b6e35a", words: "lebensmittel einkaufen" },
  shop: { label: "Shops", german: "Geschäfte", color: "#c39bff", words: "laden geschaeft einkaufen" },
  health: { label: "Health", german: "Gesundheit", color: "#ff7b7b", words: "gesundheit" },
  school: { label: "Schools & kitas", german: "Schulen & Kitas", color: "#7aa2ff", words: "bildung kinder" },
  city: { label: "City & services", german: "Stadt & Service", color: "#f0e6d2", words: "stadt" },
  transport: { label: "Getting around", german: "Mobilität", color: "#43e0c0", words: "auto verkehr" },
} as const;
export type Category = keyof typeof categories;

/**
What people here would type for a kind of place.
*/
const german: Record<string, string> = {
  "Swimming pool": "schwimmbad hallenbad", "Ice rink": "eisstadion eishalle eislaufen schlittschuh",
  Gym: "fitnessstudio", "Squash and gym": "fitnessstudio", "Outdoor gym": "trimm dich calisthenics", "Martial arts": "kampfsport",
  "Football pitch": "fussballplatz bolzplatz soccer", "Tennis court": "tennisplatz", "Sports hall": "turnhalle sporthalle",
  "Horse riding": "reiten reitplatz pferde", "Archery range": "bogenschiessen", "Athletics track": "laufbahn leichtathletik",
  "Ice stock": "stockschiessen eisstock", "Table tennis": "tischtennis", "Karting track": "kartbahn",
  Playground: "spielplatz", Restaurant: "gasthaus wirtshaus", Takeaway: "imbiss doener", "Ice cream": "eisdiele eiscafe", Pub: "kneipe",
  Supermarket: "supermarkt", Bakery: "baeckerei baecker brot semmeln", Butcher: "metzgerei metzger", "Drinks market": "getraenkemarkt",
  Drugstore: "drogerie", "Farm shop": "hofladen", Greengrocer: "obst gemuese",
  Hairdresser: "friseur frisoer", "Bike shop": "fahrrad radladen", "Car repair": "autowerkstatt werkstatt", "Car dealer": "autohaus",
  Bookshop: "buchhandlung buecher", Optician: "optiker brille", "DIY store": "baumarkt", "Clothes shop": "kleidung mode", "Shoe shop": "schuhe",
  Florist: "blumen", "Toy shop": "spielzeug spielwaren", "Furniture store": "moebel", "Beauty salon": "kosmetik nagelstudio",
  Doctor: "arzt hausarzt praxis", Dentist: "zahnarzt", Pharmacy: "apotheke", Vet: "tierarzt", Physiotherapist: "physiotherapie krankengymnastik",
  School: "schule", Kindergarten: "kita krippe", Childcare: "kita krippe", "Driving school": "fahrschule",
  Library: "bibliothek buecherei", "Town hall": "rathaus buergerbuero", Police: "polizei", "Fire station": "feuerwehr",
  "Post office": "post paket", Bank: "sparkasse geldautomat atm", ATM: "geldautomat", Church: "kirche", Mosque: "moschee",
  "Public toilet": "wc klo toilette", "Community centre": "jugendzentrum treff", "Social services": "altenheim pflegeheim", Market: "wochenmarkt markt",
  "Bus stop": "bushaltestelle haltestelle bus mvv",
  "Train station": "bahnhof bahn zug sbahn s-bahn regionalbahn mvv",
  "EV charging": "ladestation ladesaeule strom", "Petrol station": "tankstelle tanken benzin", "Car wash": "waschanlage autowaesche",
};

export interface Place {
  /** Date of the town’s OpenStreetMap snapshot, independent of the current camera. */
  placesUpdated: string;
  id: string;
  /**
  Key of its town in towns.ts.
  */
  town: string;
  name: string;
  category: Category;
  kind: string;
  x: number;
  y: number;
  /**
  Highest point of the place, where its pin stands.
  */
  top: number;
  building?: number;
  address?: string;
  near?: string;
  hours?: string;
  phone?: string;
  website?: string;
  lat: number;
  lon: number;
  osm: string;
  /** Only OSM features without a name receive a translated street label. */
  unnamed?: boolean;
  /** True for a pitch, false for the enclosing sports centre. */
  court?: boolean;
  courtCount?: number;
  aliases?: string[];
  distinction?: string;
}
export interface District {
  name: string;
  size: string;
  x: number;
  y: number;
  ground: number;
}

export type Bench = [x: number, y: number, bearing: number | null];

export interface Atlas {
  benches: Bench[];
  placesUpdated: string;
  places: Place[];
  districts: District[];
}
/**
Checks one of the JSON files that tools/town.py writes.
*/
export function readAtlas(town: string, { places, districts, placesUpdated, benches = [] }: {
  benches?: (number | null)[][];
  placesUpdated: string; places: (Omit<Place, "category" | "town" | "placesUpdated"> & { category: string })[]; districts: District[] }): Atlas {
  const known = (category: string): category is Category => category in categories;
  const entries = places.flatMap(({ category, ...place }) => (known(category) ? { ...place, category, town, placesUpdated } : []));
  const seats = benches.filter((seat): seat is Bench =>
    seat.length === 3 && Number.isFinite(seat[0]) && Number.isFinite(seat[1]) &&
    (seat[2] === null || Number.isFinite(seat[2])),
  );
  return { districts, placesUpdated, benches: seats, places: groupPlaces(entries) };
}

const street = (place: Place) => place.address ?? place.near;

export function displayName(place: Place) {
  if (!place.unnamed) return place.name;
  const name = [kindLabel(place.kind), street(place)].filter(Boolean).join(" ");
  const count = place.courtCount && place.courtCount > 1 ? ` × ${place.courtCount}` : "";
  return name + (place.distinction ?? "") + count;
}

// Separate sites on one street still need distinct labels. Only group adjacent courts of one sport.
function groupPlaces(entries: Place[]) {
  const groups = new Map<string, Place[]>();
  const places: Place[] = [];
  for (const place of entries) {
    if (place.unnamed && street(place)) {
      const key = `${place.kind}:${street(place)}`;
      const sites = groups.get(key) ?? [];
      if (place.court !== undefined) {
        const site = sites.find((p) => p.court !== undefined && Math.hypot(p.x - place.x, p.y - place.y) <= 125);
        if (site) {
          (site.aliases ??= []).push(place.id);
          site.courtCount = (site.courtCount ?? 0) + Number(place.court);
          continue;
        }
        place.courtCount = Number(place.court);
      }
      sites.push(place);
      groups.set(key, sites);
    }
    places.push(place);
  }
  for (const sites of groups.values()) {
    if (sites.length < 2) continue;
    sites.forEach((site, i) => { site.distinction = ` · ${String.fromCharCode(65 + i)}`; });
  }
  return places;
}

/**
Lets "baecker", "Bäcker" and "backer" find the same bakery.
*/
const fold = (text: string) =>
  text
    .toLowerCase()
    .replaceAll("ß", "ss")
    .replaceAll(/[äöü]/g, (letter) => ({ ä: "ae", ö: "oe", ü: "ue" })[letter] ?? letter)
    .normalize("NFD")
    .replaceAll(/\p{M}/gu, "");

// A single missing, extra, substituted or transposed character. Short words
// need an exact prefix so "Eis" doesn't match every "ein" or "ist".
function oneEdit(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length < b.length) return a.slice(i) === b.slice(i + 1);
  if (a.length > b.length) return a.slice(i + 1) === b.slice(i);
  return a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}

function fit(word: string, name: string, strong: string, weak: string): number {
  const both = ` ${name} ${strong} `;
  if (both.includes(` ${word} `)) return 5;
  if (` ${name}`.includes(` ${word}`)) return 4;
  if (both.includes(` ${word}`)) return 3;
  if (word.length > 3 && both.includes(word)) return 2;
  if (` ${weak}`.includes(` ${word}`)) return 1;
  if (word.length >= 5 && both.split(/[^a-z0-9]+/).some((token) => oneEdit(word, token))) return 0.5;
  return 0;
}

function score(query: string, name: string, strong = "", weak = "") {
  if (!query) return 1;
  if (name === query) return Infinity;
  let total = 0;
  for (const word of query.split(" ")) {
    const points = fit(word, name, strong, weak);
    if (!points) return 0;
    total += points;
  }
  return total;
}

const normalizeQuery = (text: string) => fold(text).trim().replaceAll(/\s+/g, " ");

export function searchPlaces(list: Place[], query: string, category?: Category): Place[] {
  const text = normalizeQuery(query);
  const scored = [];
  for (const place of list) {
    if (category && place.category !== category) continue;
    const { label, words: synonyms } = categories[place.category];
    const strong = fold([place.kind, germanKinds[place.kind], german[place.kind], place.address, place.near].join(" "));
    const points = score(text, fold(displayName(place)), strong, fold(`${label} ${synonyms}`));
    if (points) scored.push({ place, points });
  }
  return scored
    .toSorted((a, b) => b.points - a.points || a.place.name.localeCompare(b.place.name, "de"))
    .map(({ place }) => place);
}

export interface StreetResult {
  district?: boolean;
  name: string;
  x: number;
  y: number;
}

/** One real label position per street, even when it bends or has several segments. */
export function searchStreets(city: Pick<City, "streets" | "offset"> | undefined, query: string, districts: District[] = []): StreetResult[] {
  const text = normalizeQuery(query);
  if (!city || text.length < 3) return [];
  const streets = new Map<string, StreetResult[]>();
  for (const [name, x, y] of city.streets) {
    const anchors = streets.get(name) ?? [];
    anchors.push({ name, x: x + city.offset[0], y: y + city.offset[1] });
    streets.set(name, anchors);
  }
  // The keyboard can reach the same district and river labels that respond to taps on the map.
  const labels: StreetResult[] = [
    ...districts.map(({ name, x, y }) => ({ name, x, y, district: true })),
    ...[...streets.values()].map(anchors => anchors[anchors.length >> 1]),
  ];
  return labels
    .map(street => ({ street, points: score(text, fold(street.name)) }))
    .filter(({ points }) => points > 0)
    .sort((a, b) => b.points - a.points || a.street.name.localeCompare(b.street.name, "de"))
    .map(({ street }) => street);
}

/** Keep the place order (which can also be distance), promoting exact names before partial matches. */
export function searchRows(places: Place[], streets: StreetResult[], query: string): (StreetResult | Place)[] {
  if (!streets.length) return places;
  const text = normalizeQuery(query);
  const exact = (row: StreetResult | Place) => fold("id" in row ? displayName(row) : row.name) === text;
  return [...streets.filter(exact), ...places.filter(exact), ...places.filter((p) => !exact(p)), ...streets.filter((s) => !exact(s))];
}

/**
One line per rule of an OpenStreetMap opening_hours value.
*/
export const openingHours = (hours: string) =>
  hours
    .split(/\s*;\s*/)
    .filter(Boolean)
    .map((rule) =>
      rule
        .replaceAll(/\bPH\b/g, tr("Holidays", "Feiertage"))
        .replaceAll(/\boff\b/g, tr("closed", "geschlossen"))
        .replaceAll(/\bTu\b/g, tr("Tue", "Di"))
        .replaceAll(/\bWe\b/g, tr("Wed", "Mi"))
        .replaceAll(/\bTh\b/g, tr("Thu", "Do"))
        .replaceAll(/\bMo\b/g, tr("Mon", "Mo"))
        .replaceAll(/\bFr\b/g, tr("Fri", "Fr"))
        .replaceAll(/\bSa\b/g, tr("Sat", "Sa"))
        .replaceAll(/\bSu\b/g, tr("Sun", "So"))
        .replaceAll(/(?<=\w)-(?=\w)/g, "–")
        .replaceAll(/,(?=\S)/g, ", "),
    );
