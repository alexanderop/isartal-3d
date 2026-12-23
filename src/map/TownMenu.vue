<script setup lang="ts">
import CityIcon from "./CityIcon.vue";

defineProps<{ towns: { key: string; name: string }[]; current: string }>();
defineEmits<{ travel: [key: string] }>();
</script>

<template>
  <label class="town-menu">
    <CityIcon name="pin" />
    <select aria-label="Town" :value="current" @change="$emit('travel', ($event.target as HTMLSelectElement).value)">
      <option v-for="town in towns" :key="town.key" :value="town.key">{{ town.name }}</option>
    </select>
  </label>
</template>
