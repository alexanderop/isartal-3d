/** Shared by the live document and static previews for crawlers without JavaScript. */
export function metadata(name: string, language: "en" | "de") {
  return language === "de"
    ? {
        title: `${name} in 3D – Karte des Isartals`,
        description: `Entdecke ${name} auf der 3D-Karte des Isartals. Finde Orte, fahre mit Bus und Bahn oder erlebe die Geschichte von Geretsried.`,
      }
    : {
        title: `${name} in 3D – Isar Valley map`,
        description: `Explore ${name} on the 3D map of the Isar Valley. Find places, ride buses and trains or follow the history of Geretsried.`,
      };
}
