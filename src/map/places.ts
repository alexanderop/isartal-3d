export const categories = {
  swim: { label: "Swim & ice", color: "#4cc9f0", words: "schwimmen baden wasser eis" },
  fitness: { label: "Gyms", color: "#ff6bed", words: "fitness sport training" },
  sport: { label: "Sports", color: "#ff9f43", words: "sport sportplatz verein" },
  play: { label: "Parks & play", color: "#6ddf7c", words: "kinder" },
  food: { label: "Food & drink", color: "#ffd166", words: "essen trinken gastronomie" },
  grocery: { label: "Groceries", color: "#b6e35a", words: "lebensmittel einkaufen" },
  shop: { label: "Shops", color: "#c39bff", words: "laden geschaeft einkaufen" },
  health: { label: "Health", color: "#ff7b7b", words: "gesundheit" },
  school: { label: "Schools & kitas", color: "#7aa2ff", words: "bildung kinder" },
  city: { label: "City & services", color: "#f0e6d2", words: "stadt" },
  transport: { label: "Getting around", color: "#43e0c0", words: "auto verkehr" },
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
  "EV charging": "ladestation ladesaeule strom", "Petrol station": "tankstelle tanken benzin", "Car wash": "waschanlage autowaesche",
};

export interface Place {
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
}
export interface District {
  name: string;
  size: string;
  x: number;
  y: number;
  ground: number;
}

export interface Atlas {
  places: Place[];
  districts: District[];
}
/**
Checks one of the JSON files that tools/town.py writes.
*/
export function readAtlas(town: string, { places, districts }: { places: (Omit<Place, "category" | "town"> & { category: string })[]; districts: District[] }): Atlas {
  const known = (category: string): category is Category => category in categories;
  return { districts, places: places.flatMap(({ category, ...place }) => (known(category) ? { ...place, category, town } : [])) };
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

/**
How well one typed word fits: whole words, then beginnings, then the middle, then the category.
*/
function fit(word: string, name: string, strong: string, weak: string): number {
  const both = ` ${name} ${strong} `;
  if (both.includes(` ${word} `)) return 5;
  if (` ${name}`.includes(` ${word}`)) return 4;
  if (both.includes(` ${word}`)) return 3;
  // Short words need a word start, so "eis" does not find every "Meister".
  if (word.length > 3 && both.includes(word)) return 2;
  return ` ${weak}`.includes(` ${word}`) ? 1 : 0;
}

export function searchPlaces(list: Place[], query: string, category?: Category): Place[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const scored = [];
  for (const place of list) {
    if (category && place.category !== category) continue;
    const { label, words: synonyms } = categories[place.category];
    const strong = fold([place.kind, german[place.kind], place.address, place.near].join(" "));
    const fits = words.map((word) => fit(word, fold(place.name), strong, fold(`${label} ${synonyms}`)));
    if (!fits.includes(0)) scored.push({ place, score: fits.reduce((sum, value) => sum + value, 0) });
  }
  return scored
    .toSorted((a, b) => b.score - a.score || a.place.name.localeCompare(b.place.name, "de"))
    .map(({ place }) => place);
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
        .replaceAll(/\bPH\b/g, "Holidays")
        .replaceAll(/\boff\b/g, "closed")
        .replaceAll(/\bTu\b/g, "Tue")
        .replaceAll(/\bWe\b/g, "Wed")
        .replaceAll(/\bTh\b/g, "Thu")
        .replaceAll(/\bMo\b/g, "Mon")
        .replaceAll(/\bFr\b/g, "Fri")
        .replaceAll(/\bSa\b/g, "Sat")
        .replaceAll(/\bSu\b/g, "Sun")
        .replaceAll(/(?<=\w)-(?=\w)/g, "–")
        .replaceAll(/,(?=\S)/g, ", "),
    );
