// GitHub Pages serves the same HTML for every query string. Give crawlers a real file per town and language.
import { readFile, writeFile } from "node:fs/promises";
import { metadata } from "../src/map/metadata.ts";
import towns from "../src/data/towns.json" with { type: "json" };

const index = await readFile("dist/index.html", "utf8");
const escape = text => text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");

for (const { key, name } of towns) {
  if (!/^[a-z0-9-]+$/.test(key)) throw new Error(`Invalid town key: ${key}`);
  for (const language of ["en", "de"]) {
    const { title, description } = metadata(name, language);
    // Start the app from this page, normalizing the URL before the module reads it.
    const html = index
      .replace('<html lang="en">', `<html lang="${language}">`)
      .replace(/<title>.*?<\/title>/, `<title>${escape(title)}</title>`)
      .replace(/(property="og:title" content=")[^"]*/g, () => `property="og:title" content="${escape(title)}`)
      .replace(/((?:name="description"|property="og:description") content=")[^"]*/g, (_, tag) => tag + escape(description))
      .replace("</head>", `<script>
        const map = new URL("./", location.href);
        map.search = location.search;
        map.searchParams.set("lang", "${language}");
        map.searchParams.set("town", "${key}");
        history.replaceState(null, "", map);
      </script></head>`);
    await writeFile(`dist/${key}-${language}.html`, html);
  }
}
