<script setup lang="ts">
import { computed } from "vue";
import CityIcon from "./CityIcon.vue";
import { clock, daylight, localHour } from "./sun";

const { day } = defineProps<{ day: Date }>();
const hour = defineModel<number>({ required: true });
const { rise, set } = daylight(day);
const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "Europe/Berlin" }).format(day);
const dark = computed(() => hour.value < rise || hour.value > set);
const track = { "--rise": `${(rise / 24) * 100}%`, "--set": `${(set / 24) * 100}%` };
</script>

<template>
  <div class="clock" role="group" aria-label="Time of day" :style="track">
    <CityIcon :name="dark ? 'moon' : 'sun'" />
    <output>{{ clock(hour) }}</output>
    <input v-model.number="hour" type="range" min="0" max="23.95" step="0.05" aria-label="Time of day" :aria-valuetext="clock(hour)" />
    <small>{{ date }}</small>
    <button @click="hour = localHour(new Date())">Now</button>
  </div>
</template>
