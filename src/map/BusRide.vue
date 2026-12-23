<script setup lang="ts">
import { computed, onMounted, useTemplateRef, watch } from "vue";
import CityIcon from "./CityIcon.vue";
import { isExpress, shortStop, type Trip } from "./buses";
import { tr } from "./locale";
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

const title = useTemplateRef("title");
const focusTrip = () => title.value?.focus();
onMounted(focusTrip);
watch(() => trip.key, focusTrip, { flush: "post" });

// The timetable day can start before midnight, so the trip is placed on the side nearest to now.
const start = computed(() => (minute - trip.start < -720 ? trip.start - 1440 : trip.start));
const calls = computed(() => trip.calls.map((call) => ({ ...call, at: start.value + call.minutes, passed: start.value + call.exact < minute })));
const next = computed(() => calls.value.find((call) => !call.passed));
const upcoming = computed(() => calls.value.filter((call) => !call.passed && (trip.rail || call.town >= 0)).slice(0, 6));
</script>

<template>
  <article class="details ride" :aria-label="trip.rail ? tr('Train', 'Zug') : 'Bus'">
    <button class="return" @click="$emit('leave')"><CityIcon name="back" />{{ tr("Overview", "Übersicht") }}</button>
    <div class="lead">
      <b class="line" :class="{ express: isExpress(trip.line), rail: trip.rail }">{{ trip.line }}</b>
      <div>
        <h2 ref="title" tabindex="-1" :aria-label="`${trip.line} ${tr('to', 'nach')} ${trip.to}`">{{ trip.to }}</h2>
        <p v-if="trip.rail">{{ trip.line.startsWith("S") ? "S-Bahn" : tr("Regional train", "Regionalbahn") }}</p>
        <p v-else-if="isExpress(trip.line)">{{ tr("Express bus", "Expressbus") }}</p>
        <p aria-live="polite">{{ gone ? tr("Has left the map", "Hat die Karte verlassen") : next ? `${tr("Next", "Nächster Halt")}: ${shortStop(next.name)}, ${clock(next.at / 60)}` : tr("Arriving", "Ankunft") }}</p>
      </div>
    </div>
    <div v-if="!gone && !following" class="actions">
      <button class="primary" @click="$emit('follow')"><CityIcon name="transport" />{{ tr("Ride along", "Mitfahren") }}</button>
    </div>
    <template v-if="upcoming.length && !gone">
      <h3>{{ tr("Next stops", "Nächste Halte") }}</h3>
      <ol class="calls">
        <li v-for="call in upcoming" :key="call.metres"><time>{{ clock(call.at / 60) }}</time>{{ shortStop(call.name) }}</li>
      </ol>
    </template>
    <h3>{{ tr("Change lines", "Linie wechseln") }}</h3>
    <slot />
    <p class="note">{{ tr("Follows the MVV timetable. Delays are not included.", "Nach MVV-Fahrplan. Verspätungen sind nicht berücksichtigt.") }}</p>
  </article>
</template>
