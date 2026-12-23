<script setup lang="ts">
import { computed } from "vue";
import { tr } from "./locale";
import type { Place } from "./places";

const { place } = defineProps<{ place: Place }>();
const updated = computed(() => new Intl.DateTimeFormat(tr("en-GB", "de-DE"), {
  day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
}).format(new Date(place.placesUpdated)));
</script>

<template>
  <p class="source">
    <a :href="`https://www.openstreetmap.org/note/new#map=19/${place.lat}/${place.lon}`" target="_blank" rel="noopener noreferrer">
      {{ tr("Something wrong?", "Stimmt etwas nicht?") }}
    </a>
    {{ tr("Leave a note on OpenStreetMap. We import corrections monthly.", "Hinterlasse einen Hinweis auf OpenStreetMap. Wir übernehmen Korrekturen monatlich.") }}
    <span>{{ tr("Data updated", "Datenstand") }} <time :datetime="place.placesUpdated">{{ updated }}</time></span>
  </p>
</template>

<style scoped>
.source {
  font-size: 13px;
  line-height: 1.45;
  color: var(--soft);
}
.source a {
  color: var(--focus);
  text-decoration: underline;
  text-underline-offset: 3px;
}
.source span {
  display: block;
  margin-top: 3px;
}
</style>
