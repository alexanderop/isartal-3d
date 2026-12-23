<script setup lang="ts">
import { computed } from "vue";
import { present, residents } from "./history";

const year = defineModel<number>({ required: true });
const whole = computed(() => Math.round(year.value));
const people = computed(() => residents(whole.value));
// The slider starts shortly before the factories. Older stops rest at its left end.
const first = 1930;
const count = new Intl.NumberFormat("en-GB");
</script>

<template>
  <div class="years" role="group" aria-label="Year">
    <output>{{ whole }}</output>
    <div>
      <p>{{ people ? `About ${count.format(people)} residents` : whole < 1938 ? "Forest and a few farms" : "Factories and camps in the forest" }}</p>
      <input v-model.number="year" type="range" :min="first" :max="present" step="0.25" aria-label="Year" :aria-valuetext="String(whole)" />
    </div>
  </div>
</template>
