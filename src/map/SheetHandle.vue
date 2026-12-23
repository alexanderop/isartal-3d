<script setup lang="ts">
import { onBeforeUnmount, useTemplateRef } from "vue";
import { tr } from "./locale";

const expanded = defineModel<boolean>({ required: true });
const handle = useTemplateRef("handle");
defineExpose({ focus: () => handle.value?.focus() });

let drag: { id: number; top: number; height: number; panel: HTMLElement } | undefined;
let moved = false;

function start(event: PointerEvent) {
  const button = event.currentTarget as HTMLButtonElement;
  const panel = button.parentElement;
  if (!event.isPrimary || event.button !== 0 || !panel) return;
  button.setPointerCapture(event.pointerId);
  moved = false;
  drag = { id: event.pointerId, top: event.clientY, height: panel.offsetHeight, panel };
}

function move(event: PointerEvent) {
  if (!drag || drag.id !== event.pointerId) return;
  const distance = drag.top - event.clientY;
  if (!moved && Math.abs(distance) < 6) return;
  moved = true;
  drag.panel.style.setProperty("--sheet-height", `${drag.height + distance}px`);
  drag.panel.classList.add("dragging");
}

function reset() {
  drag?.panel.style.removeProperty("--sheet-height");
  drag?.panel.classList.remove("dragging");
  drag = undefined;
}

function end(event: PointerEvent) {
  if (!drag || drag.id !== event.pointerId) return;
  const distance = drag.top - event.clientY;
  if (Math.abs(distance) >= 28) expanded.value = distance > 0;
  reset();
}

function toggle(event: MouseEvent) {
  // A pointer release after a captured drag can also produce a click.
  if (!moved || event.detail === 0) expanded.value = !expanded.value;
}
onBeforeUnmount(reset);
</script>

<template>
  <button
    ref="handle"
    class="sheet-handle"
    :aria-expanded="expanded"
    :aria-label="expanded ? tr('Collapse panel', 'Panel einklappen') : tr('Expand panel', 'Panel ausklappen')"
    @pointerdown="start"
    @pointermove="move"
    @pointerup="end"
    @lostpointercapture="reset"
    @pointercancel="reset"
    @click="toggle"
    @keydown.up.prevent="expanded = true"
    @keydown.down.prevent="expanded = false"
  />
</template>
