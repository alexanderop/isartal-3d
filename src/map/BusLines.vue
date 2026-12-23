<script setup lang="ts" generic="Line extends { name: string; rail: boolean; now: number; next: { minute: number } }">
import { isExpress } from "./buses";
import { tr } from "./locale";
import { clock } from "./sun";

defineProps<{ lines: Line[]; current?: string }>();
defineEmits<{ board: [line: Line] }>();
function hint({ name, rail, now, next }: Line) {
  const type = rail ? tr("Train", "Zug") : isExpress(name) ? tr("Express bus", "Expressbus") : "Bus";
  return `${type} ${name}, ${now ? `${now} ${tr("in service", "unterwegs")}` : `${tr("next at", "nächste Fahrt um")} ${clock(next.minute / 60)}`}`;
}
</script>

<template>
  <div class="lines" role="group" :aria-label="tr('Bus and train lines', 'Bus- und Bahnlinien')">
    <button v-for="line in lines" :key="line.name" :data-line="line.name" :class="{ express: isExpress(line.name), rail: line.rail, now: line.now }" :aria-current="line.name === current || undefined" :aria-label="hint(line)" @click="$emit('board', line)">
      <b>{{ line.name }}</b><small>{{ line.now ? `${line.now} ${tr("now", "jetzt")}` : clock(line.next.minute / 60) }}</small>
    </button>
  </div>
</template>
