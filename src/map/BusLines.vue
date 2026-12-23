<script setup lang="ts" generic="Line extends { name: string; now: number; next: { minute: number } }">
import { isExpress } from "./buses";
import { clock } from "./sun";

defineProps<{ lines: Line[]; current?: string }>();
defineEmits<{ board: [line: Line] }>();
const hint = ({ name, now, next }: Line) => `${isExpress(name) ? "Express bus" : "Bus"} ${name}, ${now ? `${now} on the road` : `next at ${clock(next.minute / 60)}`}`;
</script>

<template>
  <div class="lines" role="group" aria-label="Bus lines">
    <button v-for="line in lines" :key="line.name" :class="{ express: isExpress(line.name), now: line.now }" :aria-current="line.name === current || undefined" :aria-label="hint(line)" @click="$emit('board', line)">
      <b>{{ line.name }}</b><small>{{ line.now ? `${line.now} now` : clock(line.next.minute / 60) }}</small>
    </button>
  </div>
</template>
