import type { View } from "./scene";

export interface Stop {
  id: string;
  when: string;
  title: string;
  text: string;
  /**
  Where the flag stands.
  */
  spot?: { x: number; y: number };
  building?: number;
  view: View;
  /**
  The years this stop shows, from arrival to the end of the text.
  */
  years: [from: number, to: number];
  /**
  A second label below the ground, in metres.
  */
  below?: { depth: number; text: string };
  /**
  Time of day: 0 is sunrise, 1 is sunset.
  */
  light: number;
  sources: { label: string; url: string }[];
}

const plans = { label: "Camp and factory plans", url: "https://www.geretsried.de/stadtgeschichte" };
const chronicle = { label: "Town chronicle", url: "https://www.geretsried.de/stadtgeschichte" };
const wikipedia = { label: "Wikipedia", url: "https://de.wikipedia.org/wiki/Geretsried" };
const anniversary = {
  label: "Town magazine, 2020",
  url: "https://www.geretsried.de/user_uploads/de/rathaus/veroeffentlichungen/stadtblatt-geretsriederleben/stadtblatt-2020-07-sonderausgabe.pdf",
};
const stein = { label: "Local history group: Stein camp", url: "https://www.arbeitskreis-historisches-geretsried.de/lager-stein" };
const monuments = { label: "Bavarian monument list", url: "https://geodaten.bayern.de/denkmal_static_data/externe_denkmalliste/pdf/denkmalliste_merge_173126.pdf" };

/*
Every claim here comes from the linked sources. Where they leave a gap, the text says so.
*/
export const stops: Stop[] = [
  {
    id: "1083",
    when: "1083",
    title: "Two farms and a chapel",
    text: "“Gerratesried” first appears in a document from 1083, when a bishop gave away a farm here. For most of the next 850 years there was little else. The wooden chapel of St. Nicholas burned down in 1722. The stone one that replaced it still stands beside the main road.",
    spot: { x: 321, y: -1316 },
    building: 2836,
    years: [1722, 1722],
    view: { x: 321, y: -1316, distance: 400, tilt: 19, heading: 198 },
    light: 0.3,
    sources: [chronicle, wikipedia],
  },
  {
    id: "1938",
    when: "1938",
    title: "Factories hidden in the forest",
    text: "In January 1938 the Nazi state began building two explosives factories in the forest here. About 800 buildings and bunkers went up, many with trees planted on their roofs as camouflage. The highlighted building held the offices of the northern factory. Today it is the town hall. Across the road stood barracks for the workers.",
    spot: { x: 53, y: 252 },
    building: 5390,
    years: [1936, 1941],
    view: { x: 53, y: 300, distance: 780, tilt: 29, heading: 38 },
    light: 0.42,
    sources: [chronicle, plans, monuments, wikipedia],
  },
  {
    id: "1942",
    when: "1939–1945",
    title: "Forced to work here",
    text: "More than 4,000 people worked in the two factories. Many were forced labourers, mostly from Poland, the Soviet Union, France, Belgium and the Netherlands. The chronicle records beatings, double shifts and barely edible food. One of their camps stood here in Stein. In April and May 1945 it took in 1,500 survivors of the death march from the Dachau concentration camp.",
    spot: { x: 915, y: -2723 },
    years: [1942, 1945],
    view: { x: 1150, y: -2500, distance: 1500, tilt: 33, heading: 48 },
    light: 0.62,
    sources: [chronicle, stein],
  },
  {
    id: "1946",
    when: "7 April 1946",
    title: "554 people from Graslitz",
    text: "On 9 April 1945 more than 2,100 American bombs fell on the factories within three minutes. After the war the US military government had them dismantled. A year later a train brought 554 Germans expelled from Graslitz, now Kraslice in the Czech Republic. They were mostly women, children and older people. Their first home was an empty barracks camp called Buchberg. It stood across the road from today’s town hall, on the Böhmwiese, a meadow named after the man who opened a pub in barrack 26.",
    spot: { x: -110, y: 150 },
    years: [1946, 1946],
    view: { x: -20, y: 210, distance: 560, tilt: 27, heading: 262 },
    light: 0.2,
    sources: [chronicle, anniversary, wikipedia],
  },
  {
    id: "1947",
    when: "1947–1950",
    title: "A Jewish community in waiting",
    text: "From March 1947 Geretsried also had a camp for Jewish survivors, most of them from Eastern Europe. At its peak 806 people lived there, with a synagogue, schools, a library and two sports clubs. After Israel was founded in May 1948, people gradually emigrated, moved to other camps or built a life in Germany. The camp used former factory housing. Local historians record a camp for displaced people here in Stein from 1945 to 1950, so this was most likely the place.",
    spot: { x: 915, y: -2723 },
    years: [1948, 1949],
    view: { x: 960, y: -2760, distance: 620, tilt: 27, heading: 20 },
    light: 0.55,
    sources: [
      { label: "House of Bavarian History", url: "https://hdbg.eu/juedisches_leben/pdf/1561" },
      stein,
      { label: "After the Shoah", url: "https://www.after-the-shoah.org/geretsried-juedisches-dp-lager-jewish-dp-camp/" },
    ],
  },
  {
    id: "1950",
    when: "1950–1970",
    title: "Workshops in bunkers become a town",
    text: "The newcomers opened workshops in the old bunkers and barracks. On 1 April 1950 Geretsried became a municipality of its own. Its first mayor, Karl Lederer, came from Graslitz himself. In 1950 it had 3,236 residents. By 1970 there were 16,222, and it became a town. The museum here tells the whole story.",
    spot: { x: -21, y: 301 },
    building: 6182,
    years: [1950, 1970],
    view: { x: 500, y: 100, distance: 2300, tilt: 34, heading: 62 },
    light: 0.62,
    sources: [chronicle, { label: "2022 census", url: "https://www.zensus2022.de/" }, wikipedia, { label: "Town museum", url: "https://www.geretsried.de/museum" }],
  },
  {
    id: "isar",
    when: "Always",
    title: "The wild river next door",
    text: "Just east of the houses, the Isar still shifts its own gravel banks. It is one of the last wild river landscapes in Europe and has been a nature reserve since 1986. On a clear day you see the Alps from here.",
    spot: { x: 1301, y: 916 },
    years: [1970, 2026],
    view: { x: 1330, y: 820, distance: 760, tilt: 9, heading: 172 },
    light: 0.8,
    sources: [wikipedia],
  },
  {
    id: "today",
    when: "Today",
    title: "Heat from 4.5 kilometres down",
    text: "On the edge of Gelting, a Canadian company is building the world’s first commercial plant of its kind. Water circulates through a closed loop of boreholes about 4.5 kilometres down and comes back hot. It has fed electricity into the grid since the end of 2025. The first of four loops is drawn to scale below the town; its direction is my guess.",
    spot: { x: -2130, y: -90 },
    years: [2026, 2026],
    below: { depth: 2250, text: "4,500 m deep" },
    view: { x: -300, y: -400, distance: 10200, tilt: 7, heading: 14, depth: 2150 },
    light: 0.93,
    sources: [{ label: "Wikipedia: geothermal project", url: "https://de.wikipedia.org/wiki/Geothermieprojekt_Geretsried" }, wikipedia],
  },
];

/**
Time to read a stop at an easy pace, in milliseconds.
*/
export const readingTime = ({ text }: Stop) => 3500 + text.split(" ").length * 330;
