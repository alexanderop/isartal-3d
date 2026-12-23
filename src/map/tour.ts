import { tr } from "./locale";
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

const plans = { get label() { return tr("Camp and factory plans", "Lager- und Werkspläne"); }, url: "https://www.geretsried.de/stadtgeschichte" };
const chronicle = { get label() { return tr("Town chronicle", "Stadtchronik"); }, url: "https://www.geretsried.de/stadtgeschichte" };
const wikipedia = { label: "Wikipedia", url: "https://de.wikipedia.org/wiki/Geretsried" };
const anniversary = {
  get label() { return tr("Town magazine, 2020", "Stadtblatt, 2020"); },
  url: "https://www.geretsried.de/user_uploads/de/rathaus/veroeffentlichungen/stadtblatt-geretsriederleben/stadtblatt-2020-07-sonderausgabe.pdf",
};
const stein = { get label() { return tr("Local history group: Stein camp", "Arbeitskreis Historisches Geretsried, Lager Stein"); }, url: "https://www.arbeitskreis-historisches-geretsried.de/lager-stein" };
const monuments = { get label() { return tr("Bavarian monument list", "Bayerische Denkmalliste"); }, url: "https://geodaten.bayern.de/denkmal_static_data/externe_denkmalliste/pdf/denkmalliste_merge_173126.pdf" };

/*
Every claim here comes from the linked sources. Where they leave a gap, the text says so.
*/
export const stops: Stop[] = [
  {
    id: "1083",
    when: "1083",
    get title() {
      return tr(
        "Two farms and a chapel",
        "Zwei Höfe und eine Kapelle",
      );
    },
    get text() {
      return tr(
        "“Gerratesried” first appears in a document from 1083, when a bishop gave away a farm here. For most of the next 850 years there was little else. The wooden chapel of St. Nicholas burned down in 1722. The stone one that replaced it still stands beside the main road.",
        "1083 taucht „Gerratesried“ zum ersten Mal in einer Urkunde auf. Ein Bischof verschenkte damals einen Hof. Fast 850 Jahre lang gab es hier kaum mehr. Die hölzerne Nikolauskapelle brannte 1722 ab. Ihr Nachfolgebau aus Stein steht noch heute an der Hauptstraße.",
      );
    },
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
    get title() {
      return tr(
        "Factories hidden in the forest",
        "Fabriken im Wald versteckt",
      );
    },
    get text() {
      return tr(
        "In January 1938 the Nazi state began building two explosives factories in the forest here. About 800 buildings and bunkers went up, many with trees planted on their roofs as camouflage. The highlighted building held the offices of the northern factory. Today it is the town hall. Across the road stood barracks for the workers.",
        "Im Januar 1938 begann der NS-Staat, hier im Wald zwei Sprengstofffabriken zu bauen. Rund 800 Gebäude und Bunker entstanden. Zur Tarnung pflanzte man auf vielen Dächern Bäume. Im markierten Gebäude saß die Verwaltung des nördlichen Werks. Heute ist es das Rathaus. Auf der anderen Straßenseite standen Wohnbaracken für die Arbeiter.",
      );
    },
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
    get title() {
      return tr(
        "Forced to work here",
        "Zur Arbeit gezwungen",
      );
    },
    get text() {
      return tr(
        "More than 4,000 people worked in the two factories. Many were forced labourers, mostly from Poland, the Soviet Union, France, Belgium and the Netherlands. The chronicle records beatings, double shifts and barely edible food. One of their camps stood here in Stein. In April and May 1945 it took in 1,500 survivors of the death march from the Dachau concentration camp.",
        "In den beiden Werken arbeiteten mehr als 4.000 Menschen. Viele mussten Zwangsarbeit leisten. Sie kamen vor allem aus Polen, der Sowjetunion, Frankreich, Belgien und den Niederlanden. Die Chronik berichtet von Schlägen, Doppelschichten und kaum genießbarem Essen. Eines ihrer Lager stand hier in Stein. Im April und Mai 1945 nahm es 1.500 Überlebende des Todesmarschs aus dem KZ Dachau auf.",
      );
    },
    spot: { x: 915, y: -2723 },
    years: [1942, 1945],
    view: { x: 1150, y: -2500, distance: 1500, tilt: 33, heading: 48 },
    light: 0.62,
    sources: [chronicle, stein],
  },
  {
    id: "1946",
    get when() { return tr("7 April 1946", "7. April 1946"); },
    get title() {
      return tr(
        "554 people from Graslitz",
        "554 Menschen aus Graslitz",
      );
    },
    get text() {
      return tr(
        "On 9 April 1945 more than 2,100 American bombs fell on the factories within three minutes. After the war the US military government had them dismantled. A year later a train brought 554 Germans expelled from Graslitz, now Kraslice in the Czech Republic. They were mostly women, children and older people. Their first home was an empty barracks camp called Buchberg. It stood across the road from today’s town hall, on the Böhmwiese, a meadow named after the man who opened a pub in barrack 26.",
        "Am 9. April 1945 fielen innerhalb von drei Minuten mehr als 2.100 amerikanische Bomben auf die Werke. Nach dem Krieg ließ die US-Militärregierung sie demontieren. Ein Jahr später brachte ein Zug 554 Deutsche hierher, die aus Graslitz vertrieben worden waren, dem heutigen Kraslice in Tschechien. Es waren vor allem Frauen, Kinder und ältere Menschen. Ihre erste Unterkunft war das leere Barackenlager Buchberg. Es stand gegenüber dem heutigen Rathaus auf der Böhmwiese. Sie trägt den Namen des Mannes, der in Baracke 26 eine Gaststätte eröffnete.",
      );
    },
    spot: { x: -110, y: 150 },
    years: [1946, 1946],
    view: { x: -20, y: 210, distance: 560, tilt: 27, heading: 262 },
    light: 0.2,
    sources: [chronicle, anniversary, wikipedia],
  },
  {
    id: "1947",
    when: "1947–1950",
    get title() {
      return tr(
        "A Jewish community in waiting",
        "Eine jüdische Gemeinde auf Zeit",
      );
    },
    get text() {
      return tr(
        "From March 1947 Geretsried also had a camp for Jewish survivors, most of them from Eastern Europe. At its peak 806 people lived there, with a synagogue, schools, a library and two sports clubs. After Israel was founded in May 1948, people gradually emigrated, moved to other camps or built a life in Germany. The camp used former factory housing. Local historians record a camp for displaced people here in Stein from 1945 to 1950, so this was most likely the place.",
        "Ab März 1947 gab es in Geretsried auch ein Lager für jüdische Überlebende, meist aus Osteuropa. Zeitweise lebten dort 806 Menschen. Es gab eine Synagoge, Schulen, eine Bibliothek und zwei Sportvereine. Nach der Gründung Israels im Mai 1948 wanderten viele nach und nach aus, zogen in andere Lager oder bauten sich in Deutschland ein Leben auf. Das Lager nutzte ehemalige Werkswohnungen. Lokalhistoriker belegen hier in Stein von 1945 bis 1950 ein Lager für Displaced Persons. Wahrscheinlich befand es sich also hier.",
      );
    },
    spot: { x: 915, y: -2723 },
    years: [1948, 1949],
    view: { x: 960, y: -2760, distance: 620, tilt: 27, heading: 20 },
    light: 0.55,
    sources: [
      { get label() { return tr("House of Bavarian History", "Haus der Bayerischen Geschichte"); }, url: "https://hdbg.eu/juedisches_leben/pdf/1561" },
      stein,
      { get label() { return tr("After the Shoah", "Nach der Shoah"); }, url: "https://www.after-the-shoah.org/geretsried-juedisches-dp-lager-jewish-dp-camp/" },
    ],
  },
  {
    id: "1950",
    when: "1950–1970",
    get title() {
      return tr(
        "Workshops in bunkers become a town",
        "Aus Werkstätten in Bunkern wird eine Stadt",
      );
    },
    get text() {
      return tr(
        "The newcomers opened workshops in the old bunkers and barracks. On 1 April 1950 Geretsried became a municipality of its own. Its first mayor, Karl Lederer, came from Graslitz himself. In 1950 it had 3,236 residents. By 1970 there were 16,222, and it became a town. The museum here tells the whole story.",
        "Die Neuankömmlinge eröffneten Werkstätten in den alten Bunkern und Baracken. Am 1. April 1950 wurde Geretsried eine eigene Gemeinde. Ihr erster Bürgermeister Karl Lederer kam selbst aus Graslitz. 1950 lebten hier 3.236 Menschen. 1970 waren es 16.222 und Geretsried wurde zur Stadt erhoben. Das Museum hier erzählt die ganze Geschichte.",
      );
    },
    spot: { x: -21, y: 301 },
    building: 6182,
    years: [1950, 1970],
    view: { x: 500, y: 100, distance: 2300, tilt: 34, heading: 62 },
    light: 0.62,
    sources: [chronicle, { get label() { return tr("2022 census", "Zensus 2022"); }, url: "https://www.zensus2022.de/" }, wikipedia, { get label() { return tr("Town museum", "Stadtmuseum"); }, url: "https://www.geretsried.de/museum" }],
  },
  {
    id: "isar",
    get when() { return tr("Always", "Seit jeher"); },
    get title() {
      return tr(
        "The wild river next door",
        "Der wilde Fluss vor der Haustür",
      );
    },
    get text() {
      return tr(
        "Just east of the houses, the Isar still shifts its own gravel banks. It is one of the last wild river landscapes in Europe and has been a nature reserve since 1986. On a clear day you see the Alps from here.",
        "Gleich östlich der Häuser verlagert die Isar noch selbst ihre Kiesbänke. Sie ist eine der letzten Wildflusslandschaften Europas und steht hier seit 1986 unter Naturschutz. Bei klarem Wetter sieht man von hier die Alpen.",
      );
    },
    spot: { x: 1301, y: 916 },
    years: [1970, 2026],
    view: { x: 1330, y: 820, distance: 760, tilt: 9, heading: 172 },
    light: 0.8,
    sources: [wikipedia],
  },
  {
    id: "today",
    get when() { return tr("Today", "Heute"); },
    get title() {
      return tr(
        "Heat from 4.5 kilometres down",
        "Wärme aus 4,5 Kilometern Tiefe",
      );
    },
    get text() {
      return tr(
        "On the edge of Gelting, a Canadian company is building the world’s first commercial plant of its kind. Water circulates through a closed loop of boreholes about 4.5 kilometres down and comes back hot. It has fed electricity into the grid since the end of 2025. The first of four loops is drawn to scale below the town; its direction is my guess.",
        "Am Ortsrand von Gelting baut ein kanadisches Unternehmen die weltweit erste kommerzielle Anlage dieser Art. Wasser fließt in einem geschlossenen Kreislauf durch Bohrungen in rund 4,5 Kilometern Tiefe und kommt heiß zurück. Seit Ende 2025 speist die Anlage Strom ins Netz ein. Die erste von vier Schleifen ist unter der Stadt maßstabsgetreu eingezeichnet. Ihre Richtung habe ich geschätzt.",
      );
    },
    spot: { x: -2130, y: -90 },
    years: [2026, 2026],
    below: { depth: 2250, get text() { return tr("4,500 m deep", "4.500 m tief"); } },
    view: { x: -300, y: -400, distance: 10200, tilt: 7, heading: 14, depth: 2150 },
    light: 0.93,
    sources: [{ get label() { return tr("Wikipedia: geothermal project", "Wikipedia zum Geothermieprojekt"); }, url: "https://de.wikipedia.org/wiki/Geothermieprojekt_Geretsried" }, wikipedia],
  },
];

/**
Time to read a stop at an easy pace, in milliseconds.
*/
export const readingTime = ({ text }: Stop) => 3500 + text.split(" ").length * 330;
