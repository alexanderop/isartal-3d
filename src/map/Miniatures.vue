<script setup lang="ts">
import { useTemplateRef } from "vue";
import { language, tr } from "./locale";
import { towns } from "./towns";
import { visits, type Visit } from "./miniatures/scenes";
import CityIcon from "./CityIcon.vue";

defineProps<{ active?: Visit; busy: boolean; time: number; paused: boolean }>();
const emit = defineEmits<{ choose: [visit: Visit]; end: []; seek: [seconds: number, pause: boolean] }>();
const dialog = useTemplateRef("dialog");
const button = useTemplateRef("button");
function monthAt(seconds: number) {
  return new Date(2026, Math.floor(seconds / 4), 15).toLocaleString(language.value, { month: "long" });
}
function choose(visit: Visit) {
  dialog.value?.close();
  emit("choose", visit);
  button.value?.focus({ preventScroll: true });
}
</script>

<template>
  <div class="miniatures" :class="{ active }">
    <button ref="button" class="launch" aria-haspopup="dialog" :disabled="busy" @click="dialog?.showModal()">
      <CityIcon :name="active?.icon ?? 'miniature'" />
      <span><small v-if="active">Simulation{{ active.id === 'seasons' ? ' · ' + monthAt(time) : '' }}</small>{{ active ? tr(...active.title) : tr("Miniature world", "Miniaturwelt") }}</span>
      <CityIcon name="next" />
    </button>
    <button v-if="active" class="icon" :aria-label="tr('End scene', 'Szene beenden')" @click="emit('end')"><CityIcon name="close" /></button>
    <div v-if="active" class="playback">
      <button class="icon" :disabled="busy" :aria-label="paused ? tr('Play scene', 'Szene abspielen') : tr('Pause scene', 'Szene pausieren')"
        @click="emit('seek', time >= active.duration ? 0 : time, !paused)"><CityIcon :name="paused ? 'start' : 'pause'" /></button>
      <input type="range" min="0" :max="active.duration" :value="time" :disabled="busy" :aria-label="tr('Scene time', 'Szenenzeit')"
        @input="emit('seek', Number(($event.target as HTMLInputElement).value), true)" />
      <small>{{ time }} / {{ active.duration }} s</small>
    </div>
    <dialog ref="dialog" aria-labelledby="mini-title" @keydown.stop @click.self="dialog?.close()">
      <div class="chooser">
        <header>
          <h2 id="mini-title">{{ tr("Miniature world", "Miniaturwelt") }}</h2>
          <button class="icon" :aria-label="tr('Close', 'Schließen')" @click="dialog?.close()"><CityIcon name="close" /></button>
        </header>
        <p>{{ tr("Pick a simulation to watch up close. Events and timings are staged.", "Wähle eine Simulation zum Zuschauen. Ereignisse und Zeiten sind inszeniert.") }}</p>
        <button v-for="visit in visits" :key="visit.id" class="item" :style="{ '--accent': visit.color }" @click="choose(visit)">
          <i><CityIcon :name="visit.icon" /></i>
          <span>{{ tr(...visit.title) }}<small>{{ towns.find(town => town.key === visit.town)?.name }} · {{ visit.duration }} s</small></span>
          <CityIcon name="start" />
        </button>
      </div>
    </dialog>
  </div>
</template>

<style scoped>
.miniatures, header, .launch, .item { display: flex; align-items: center; gap: 10px; }
.miniatures { flex-wrap: wrap; }
.playback { display: flex; gap: 10px; align-items: center; width: 100%; font-variant-numeric: tabular-nums; }
input { accent-color: #79ebce; flex: 1; min-width: 0; cursor: pointer; }
header { justify-content: space-between; }
.launch, .item { flex: 1; text-align: left; font-weight: 600; min-height: 44px; border-radius: 12px; }
.launch { color: #98f4dc; background: #43e0c012; padding: 6px 12px; border: 1px solid #43e0c04a; }
.launch:hover { background: #43e0c025; }
span { flex: 1; }
small, p { display: block; font-size: 13px; font-weight: 400; color: #bcc9da; }
dialog { width: min(720px, 94vw); max-height: 88dvh; margin: auto; padding: 0; color: white; background: #121b2b; border: 1px solid #ffffff24; border-radius: 18px; }
dialog::backdrop { background: #0408149c; }
.chooser { padding: 16px; }
@media (min-width: 700px) {
  .chooser { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 8px; }
  header, p { grid-column: 1 / -1; }
}
h2 { font-size: 22px; }
p { margin: 8px 0 14px; line-height: 1.45; }
.item { width: 100%; padding: 10px; margin-top: 6px; background: #ffffff08; }
.item:hover { background: #ffffff14; }
.item > svg { width: 16px; color: var(--accent); }
i { display: grid; place-items: center; width: 38px; height: 38px; border-radius: 11px; background: color-mix(in srgb, var(--accent) 12%, transparent); color: var(--accent); }
</style>
