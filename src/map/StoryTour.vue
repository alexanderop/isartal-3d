<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef, watch } from "vue";
import { tr } from "./locale";
import CityIcon from "./CityIcon.vue";
import { readingTime, stops } from "./tour";

const { index, flight } = defineProps<{
  index: number;
  /**
  Milliseconds the camera needs to arrive.
  */
  flight: number;
}>();
const playing = defineModel<boolean>("playing", { required: true });
const emit = defineEmits<{ visit: [index: number]; leave: [] }>();

const stop = computed(() => stops[index]);
const last = computed(() => index === stops.length - 1);
const title = useTemplateRef("title");
const finished = ref(false);
onMounted(() => title.value?.focus({ preventScroll: true }));

function next() {
  if (!last.value) {
    emit("visit", index + 1);
    return;
  }
  playing.value = false;
  finished.value = true;
}
function toggle() {
  if (finished.value) emit("visit", 0);
  playing.value = !playing.value;
}
watch(
  () => index,
  () => {
    finished.value = false;
    // Screen readers and keyboards follow the story too.
    title.value?.focus({ preventScroll: true });
  },
  { flush: "post" },
);
</script>

<template>
  <article class="story" :aria-label="tr('The story of Geretsried', 'Die Geschichte von Geretsried')">
    <button class="return" @click="emit('leave')"><CityIcon name="close" />{{ tr('Leave the story', 'Rundgang beenden') }}</button>
    <ol class="steps" :style="{ '--wait': `${flight + readingTime(stop)}ms` }">
      <li v-for="(other, i) in stops" :key="other.id">
        <button
          :aria-label="`${other.when}: ${other.title}`"
          :aria-current="i === index ? 'step' : undefined"
          :class="{ done: i < index, playing }"
          @click="emit('visit', i)"
          @animationend="next"
        />
      </li>
    </ol>
    <div>
      <p class="when">{{ stop.when }}</p>
      <h2 ref="title" tabindex="-1">{{ stop.title }}</h2>
    </div>
    <p>{{ stop.text }}</p>
    <p class="sources">
      {{ tr('Sources', 'Quellen') }}:
      <template v-for="(source, i) in stop.sources" :key="source.url">{{ i ? ", " : "" }}<a :href="source.url" target="_blank" rel="noopener noreferrer">{{ source.label }}</a></template>
    </p>
    <div class="actions">
      <button :disabled="!index" :aria-label="tr('Previous stop', 'Vorherige Station')" @click="emit('visit', index - 1)"><CityIcon name="back" /></button>
      <button class="primary" @click="toggle"><CityIcon :name="playing ? 'pause' : 'start'" />{{ playing ? "Pause" : finished ? tr("Play again", "Erneut abspielen") : tr("Play", "Abspielen") }}</button>
      <button :disabled="last" :aria-label="tr('Next stop', 'Nächste Station')" @click="emit('visit', index + 1)"><CityIcon name="next" /></button>
    </div>
  </article>
</template>
