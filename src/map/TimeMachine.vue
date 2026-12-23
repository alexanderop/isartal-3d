<script setup lang="ts">
import { computed } from "vue";
import { tr } from "./locale";
import { present, residents } from "./history";

const year = defineModel<number>({ required: true });
const whole = computed(() => Math.round(year.value));
const people = computed(() => residents(whole.value));
// The slider starts shortly before the factories. Older stops rest at its left end.
const first = 1930;
const description = computed(() => {
  if (!people.value) return whole.value < 1938
    ? tr("Forest and a few farms", "Wald und einige Höfe")
    : tr("Factories and camps in the forest", "Fabriken und Lager im Wald");
  const count = people.value.toLocaleString(tr("en-GB", "de-DE"));
  return tr(`About ${count} residents`, `Rund ${count} Einwohner`);
});
</script>

<template>
  <div class="years" role="group" :aria-label="tr('Year', 'Jahr')">
    <output aria-live="off">{{ whole }}</output>
    <div>
      <p>{{ description }}</p>
      <input v-model.number="year" type="range" :min="first" :max="present" step="0.25" :aria-label="tr('Year', 'Jahr')" :aria-valuetext="String(whole)" />
    </div>
  </div>
</template>
