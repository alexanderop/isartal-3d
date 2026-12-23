<script setup lang="ts">
import { computed } from "vue";
import CityIcon from "./CityIcon.vue";
import { isExpress, shortStop, type Trip } from "./buses";
import { clock } from "./sun";

const { trip, minute, following, gone } = defineProps<{
  trip: Trip;
  /**
  Minutes since midnight on the map.
  */
  minute: number;
  following: boolean;
  gone: boolean;
}>();
defineEmits<{ leave: []; follow: [] }>();

// The timetable day can start before midnight, so the trip is placed on the side nearest to now.
const start = computed(() => (minute - trip.start < -720 ? trip.start - 1440 : trip.start));
const calls = computed(() => trip.calls.map((call) => ({ ...call, at: start.value + call.minutes, passed: start.value + call.exact < minute })));
const next = computed(() => calls.value.find((call) => !call.passed));
const upcoming = computed(() => calls.value.filter((call) => !call.passed && call.town >= 0).slice(0, 6));
</script>

<template>
  <article class="details ride" aria-label="Bus">
    <button class="return" @click="$emit('leave')"><CityIcon name="back" />Overview</button>
    <div class="lead">
      <b class="line" :class="{ express: isExpress(trip.line) }">{{ trip.line }}</b>
      <div>
        <h2>{{ trip.to }}</h2>
        <p v-if="isExpress(trip.line)">Express bus</p>
        <p>{{ gone ? "Has left the map" : next ? `Next: ${shortStop(next.name)}, ${clock(next.at / 60)}` : "Arriving" }}</p>
      </div>
    </div>
    <div v-if="!gone && !following" class="actions">
      <button class="primary" @click="$emit('follow')"><CityIcon name="transport" />Ride along</button>
    </div>
    <template v-if="upcoming.length && !gone">
      <h3>Next stops</h3>
      <ol class="calls">
        <li v-for="call in upcoming" :key="call.metres"><time>{{ clock(call.at / 60) }}</time>{{ shortStop(call.name) }}</li>
      </ol>
    </template>
    <h3>Change lines</h3>
    <slot />
    <p class="note">Follows the MVV timetable. Delays are not included.</p>
  </article>
</template>
