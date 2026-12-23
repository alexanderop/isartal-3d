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
          <g v-for="region in map.regions" :key="region.key"
            :class="{ current: region.key === current }" @click="choose(region.key)">
            <polygon v-for="points in region.polygons" :key="points" :points="points" />
          </g>
          <g v-for="region in map.regions" :key="region.key" pointer-events="none">
            <line :x1="region.point.x" :y1="region.point.y" :x2="region.badge.x" :y2="region.badge.y" stroke="#a5ffe9" />
            <circle :cx="region.point.x" :cy="region.point.y" r="2" fill="#a5ffe9" />
          </g>
          <g v-if="target && camera" pointer-events="none" :transform="`translate(${target.x} ${target.y}) rotate(${camera.heading})`">
            <path d="M0 0 -12 -20 Q0 -27 12 -20 Z" fill="#ff6bed88" />
            <circle r="5" fill="#ff6bed" stroke="white" stroke-width="2" />
          </g>
          <g v-for="(region, index) in map.regions" :key="region.key"
            :class="{ current: region.key === current }" @click="choose(region.key)">
            <circle class="badge" :cx="region.badge.x" :cy="region.badge.y" r="10" />
            <text :x="region.badge.x" :y="region.badge.y + 4" text-anchor="middle">{{ index + 1 }}</text>
          </g>
        </svg>
        <small aria-hidden="true">↑ N</small>
      </div>
      <p v-if="target">{{ tr("Camera position", "Kameraposition") }}</p>
      <div class="destinations">
        <button v-for="(region, index) in map.regions" :key="region.key" :aria-current="region.key === current ? 'location' : undefined"
          @click="choose(region.key)">
          <span aria-hidden="true">{{ index + 1 }}</span>{{ region.name }}
        </button>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.overview {
  margin: auto;
  width: min(410px, 94vw);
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
    padding: 8px 12px 12px;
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
    margin: 6px 0;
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
  height: min(36dvh, 360px);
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
  }
  & g {
    cursor: pointer;
    &.current polygon, &:hover polygon {
      fill: #347e77;
    }
  }
  & .badge {
    fill: #0c1526;
    stroke: #91c8ba;
    stroke-width: 1;
  }
  & text {
    fill: #eef3fb;
    font-size: 12px;
    font-weight: 600;
  }
  & .current, & g:hover {
    & .badge { fill: #9af4de; }
    & text { fill: #0c2524; }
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
.destinations {
  display: grid;
  grid-template-columns: minmax(0, 0.94fr) minmax(0, 1.06fr);
  gap: 2px;
  & button {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    padding: 3px 4px;
    color: #eef3fb;
    font-size: 13px;
    text-align: left;
    line-height: 1.2;
    border-radius: 9px;
    overflow-wrap: anywhere;
    & span {
      flex: none;
      width: 21px;
      line-height: 21px;
      background: #294f50;
      border-radius: 50%;
      text-align: center;
      font-weight: 600;
    }
    &:is([aria-current], :hover) {
      background: #294f50;
      & span {
        color: #0c2524;
        background: #9af4de;
      }
    }
  }
}
</style>
