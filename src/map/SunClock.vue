<script setup lang="ts">
import { computed } from "vue";
import CityIcon from "./CityIcon.vue";
import { tr } from "./locale";
import { clock, daylight } from "./sun";

const { day } = defineProps<{ day: Date }>();
defineEmits<{ now: [] }>();
const hour = defineModel<number>({ required: true });
const light = computed(() => daylight(day));
const date = computed(() => new Intl.DateTimeFormat(tr("en-GB", "de-DE"), { day: "numeric", month: "long", timeZone: "Europe/Berlin" }).format(day));
const dark = computed(() => hour.value < light.value.rise || hour.value > light.value.set);
const track = computed(() => ({ "--rise": `${(light.value.rise / 24) * 100}%`, "--set": `${(light.value.set / 24) * 100}%` }));
</script>

<template>
  <div class="clock" role="group" :aria-label="tr('Time of day', 'Uhrzeit')" :style="track">
    <CityIcon :name="dark ? 'moon' : 'sun'" />
    <output>{{ clock(hour) }}</output>
    <input v-model.number="hour" type="range" min="0" max="23.95" step="0.05" :aria-label="tr('Time of day', 'Uhrzeit')" :aria-valuetext="clock(hour)" />
    <small>{{ date }}</small>
    <button @click="$emit('now')">{{ tr("Now", "Jetzt") }}</button>
    <slot />
  </div>
</template>
