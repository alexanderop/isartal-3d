<script setup lang="ts">
import { computed, shallowRef, useTemplateRef } from "vue";
import { tr } from "./locale";
import CityIcon from "./CityIcon.vue";
import { overview } from "./overview";
import type { View } from "./scene";
import type { TownInfo } from "./towns";

const { towns, current } = defineProps<{ towns: TownInfo[]; current: string }>();
const emit = defineEmits<{ travel: [key: string] }>();
const dialog = useTemplateRef("dialog");
const map = computed(() => overview(towns));
let lastView: View | undefined;
const camera = shallowRef<View>();
function open() {
  camera.value = lastView;
  dialog.value?.showModal();
}
const target = computed(() => camera.value && map.value.project(camera.value.x, camera.value.y));
const title = computed(() => tr("Town map", "Ortskarte"));
function choose(key: string) {
  dialog.value?.close();
  emit("travel", key);
}
defineExpose({
  update(view: View) {
    lastView = view;
    if (dialog.value?.open) camera.value = view;
  },
});
</script>

<template>
  <label class="town-menu">
    <CityIcon name="pin" />
    <select :aria-label="tr('Town', 'Ort')" :value="current" @change="$emit('travel', ($event.target as HTMLSelectElement).value)">
      <option v-for="town in towns" :key="town.key" :value="town.key">{{ town.name }}</option>
    </select>
  </label>
  <button class="overview-trigger" :aria-label="title" :title="title" aria-haspopup="dialog" @click="open">
    <CityIcon name="map" />
  </button>
  <dialog ref="dialog" class="overview" :aria-label="title" @keydown.stop @click.self="dialog?.close()">
    <div>
      <header>
        <h2>{{ title }}</h2>
        <button class="icon" :aria-label="tr('Close map', 'Ortskarte schließen')" @click="dialog?.close()"><CityIcon name="close" /></button>
      </header>
      <div class="valley">
        <svg :viewBox="`0 0 ${map.width} ${map.height}`" aria-hidden="true">
          <polygon v-for="region in map.regions" :key="region.key" :points="region.points"
            :class="{ current: region.key === current }" @click="choose(region.key)" />
          <circle v-for="region in map.regions" :key="region.key" :cx="region.left * map.width" :cy="region.top * map.height" r="3.5"
            fill="#a5ffe9" stroke="#132e34" stroke-width="1.5" pointer-events="none" />
          <g v-if="target && camera" :transform="`translate(${target.x} ${target.y}) rotate(${camera.heading})`">
            <path d="M0 0 -12 -20 Q0 -27 12 -20 Z" fill="#ff6bed88" />
            <circle r="5" fill="#ff6bed" stroke="white" stroke-width="2" />
          </g>
        </svg>
        <button v-for="region in map.regions" :key="region.key" :aria-current="region.key === current ? 'location' : undefined"
          :class="{ west: region.left > 0.5 }" :style="{ left: `${region.left * 100}%`, top: `${region.top * 100}%` }" @click="choose(region.key)">
          <span>{{ region.name }}</span>
        </button>
        <small aria-hidden="true">↑ N</small>
      </div>
      <p v-if="target">{{ tr("Camera position", "Kameraposition") }}</p>
    </div>
  </dialog>
</template>

<style scoped>
.overview {
  margin: auto;
  width: min(332px, 94vw);
  max-height: 92dvh;
  border: 1px solid #ffffff30;
  border-radius: 20px;
  color: #eef3fb;
  background: #121a2a;
  box-shadow: 0 16px 70px #0006;
  &::backdrop {
    background: #06101b77;
  }
  & > div {
    padding: 10px 15px 15px;
  }
  & header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 10px;
  }
  & h2 {
    font-size: 18px;
    font-weight: 600;
  }
  & p {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    margin-top: 12px;
    color: var(--soft);
    font-size: 13px;
    &::before {
      content: "";
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: var(--focus);
      border: 1px solid #fff;
    }
  }
}
.valley {
  position: relative;
  aspect-ratio: 300 / 320;
  background: radial-gradient(circle, #20354c, #0b1423);
  border-radius: 14px;
  & svg {
    display: block;
    width: 100%;
    height: 100%;
    stroke: none;
  }
  & polygon {
    fill: #294f50;
    stroke: #91c8ba;
    stroke-width: 1.5;
    cursor: pointer;
    &.current {
      fill: #347e77;
    }
    &:hover {
      fill: #407374;
    }
  }
  & g, & small {
    pointer-events: none;
  }
  & button {
    position: absolute;
    display: flex;
    align-items: center;
    min-height: 44px;
    padding-left: 11px;
    translate: 0 -50%;
    &.west {
      translate: -100% -50%;
      padding: 0 11px 0 0;
    }
    & span {
      padding: 5px 9px;
      white-space: nowrap;
      color: #eef3fb;
      font-size: 14px;
      font-weight: 600;
      background: #0c1526;
      border: 1px solid #49617b;
      border-radius: 10px;
    }
    &:is([aria-current], :hover) span {
      color: #0c2524;
      background: #9af4de;
      border-color: #9af4de;
    }
  }
  & small {
    position: absolute;
    top: 12px;
    right: 12px;
    font-size: 13px;
    font-weight: 600;
    color: var(--soft);
  }
}
</style>
