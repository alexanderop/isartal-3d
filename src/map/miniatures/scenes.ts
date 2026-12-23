import type { View } from "../scene";
import type { IconName } from "../icons";

export interface Visit {
  id: string;
  town: string;
  title: [en: string, de: string];
  icon: IconName;
  color: string;
  view: View;
  phone: number;
  duration: number;
  nearby?: string[];
}

export const visits: Visit[] = [
  { id: "fire", town: "geretsried", title: ["Fire brigade drill", "Feuerwehrübung"], icon: "siren", color: "#ff9178",
    view: { x: 1937, y: -2254, distance: 53, tilt: 37, heading: 18 }, phone: 68, duration: 42 },
  { id: "transfer", town: "wolfratshausen", title: ["From the S7 to the X970", "Von der S7 zum X970"], icon: "transport", color: "#70e3ce",
    view: { x: -2921, y: 4630, distance: 42, tilt: 49, heading: 110 }, phone: 58, duration: 38 },
  { id: "traffic", town: "geretsried", title: ["At the crossroads", "An der Kreuzung"], icon: "route", color: "#a7c7ff",
    view: { x: 496, y: 51, distance: 90, tilt: 47, heading: 35 }, phone: 126, duration: 45 },
  { id: "market", town: "geretsried", title: ["Market morning", "Markttag am Karl-Lederer-Platz"], icon: "grocery", color: "#ffc978",
    view: { x: 135, y: 301, distance: 26, tilt: 38, heading: 30 }, phone: 43, duration: 52 },
  { id: "raft", town: "pupplinger-au", title: ["Raft on the Isar", "Floßfahrt auf der Isar"], icon: "swim", color: "#6bd4ff", nearby: ["wolfratshausen"],
    view: { x: -1528, y: 4950, distance: 41, tilt: 29, heading: 305 }, phone: 60, duration: 45 },
  { id: "farm", town: "koenigsdorf", title: ["Hay harvest", "Heuernte"], icon: "miniature", color: "#c5e87f",
    view: { x: 1096, y: -8930, distance: 93, tilt: 44, heading: 12 }, phone: 139, duration: 48 },
  { id: "sail", town: "muensing", title: ["Sailing on Lake Starnberg", "Segeln am Starnberger See"], icon: "swim", color: "#6bd4ff",
    view: { x: -9403, y: -3100, distance: 72, tilt: 25, heading: 90 }, phone: 96, duration: 40 },
  { id: "horses", town: "eurasburg", title: ["Horses in the meadow", "Pferde auf der Weide"], icon: "miniature", color: "#e5bf92",
    view: { x: -6973, y: -6945, distance: 33, tilt: 26, heading: 8 }, phone: 44, duration: 24 },
  { id: "deer", town: "wolfratshauser-forst", title: ["Deer in the clearing", "Rehe auf der Lichtung"], icon: "miniature", color: "#c5e87f", nearby: ["geretsried"],
    view: { x: 2345, y: -747, distance: 24, tilt: 36, heading: 10 }, phone: 32, duration: 24 },
  { id: "seasons", town: "geretsried", title: ["Four seasons in a day", "Vier Jahreszeiten an einem Tag"], icon: "sun", color: "#ffda8a",
    view: { x: 135, y: 301, distance: 167, tilt: 35, heading: 110 }, phone: 203, duration: 48 },
  { id: "football", town: "geretsried", title: ["Kickoff at Isarau Stadium", "Anpfiff im Isarau-Stadion"], icon: "sport", color: "#b5ed83",
    view: { x: 790.68, y: -274.44, distance: 60, tilt: 45, heading: 59 }, phone: 80, duration: 36 },
  { id: "tennis", town: "geretsried", title: ["Tennis rally", "Ballwechsel beim Tennis"], icon: "sport", color: "#d8f56e",
    view: { x: 783.3, y: 1113, distance: 41, tilt: 43, heading: 20 }, phone: 49, duration: 24 },
  { id: "fans", town: "geretsried", title: ["Fans at the ice arena", "Fans am Eisstadion"], icon: "sport", color: "#89caff",
    view: { x: 1139, y: -296, distance: 37, tilt: 27, heading: 322 }, phone: 50, duration: 25 },
  { id: "hike", town: "wackersberg", title: ["Hike to the Blomberghaus", "Zum Blomberghaus"], icon: "route", color: "#b5ed83",
    view: { x: 3033, y: -15109, distance: 21, tilt: 41, heading: 170 }, phone: 29, duration: 48 },
  { id: "park", town: "bad-heilbrunn", title: ["In the herb garden", "Im Kräutererlebnispark"], icon: "miniature", color: "#b5ed83",
    view: { x: 16, y: -13794, distance: 18, tilt: 37, heading: 340 }, phone: 26, duration: 42 },
  { id: "stroll", town: "bad-toelz", title: ["Stroll along Marktstraße", "Bummel durch die Marktstraße"], icon: "shop", color: "#ffe590",
    view: { x: 7552, y: -12117, distance: 22, tilt: 33, heading: 83 }, phone: 30, duration: 48 },
  { id: "wedding", town: "dietramszell", title: ["Wedding at the monastery", "Hochzeit am Kloster"], icon: "city", color: "#ffafd3",
    view: { x: 9920, y: -2174, distance: 19, tilt: 39, heading: 85 }, phone: 26, duration: 26 },
  { id: "cycle", town: "egling", title: ["Bike ride near Egling", "Radtour bei Egling"], icon: "route", color: "#9fc9ff",
    view: { x: 2829, y: 6141, distance: 24, tilt: 31, heading: 315 }, phone: 32, duration: 40 },
  { id: "festival", town: "geretsried", title: ["Festival on the square", "Platzfest"], icon: "food", color: "#ffc978",
    view: { x: 135, y: 301, distance: 26, tilt: 38, heading: 30 }, phone: 43, duration: 52 },
  { id: "swim", town: "muensing", title: ["Swimming in Lake Starnberg", "Baden am Starnberger See"], icon: "swim", color: "#6bd4ff",
    view: { x: -9359, y: -2998, distance: 16, tilt: 32, heading: 103 }, phone: 21, duration: 30 },
  { id: "advent", town: "geretsried", title: ["Advent market at dusk", "Adventsmarkt in der Dämmerung"], icon: "moon", color: "#ffc978",
    view: { x: 135, y: 301, distance: 30, tilt: 34, heading: 30 }, phone: 47, duration: 52 },
];
