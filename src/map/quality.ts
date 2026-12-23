interface Device {
  hardwareConcurrency: number;
  deviceMemory?: number;
}

export function initialSaver(device: Device, choice?: string | null) {
  if (choice === "on" || choice === "off") return choice === "on";
  return device.hardwareConcurrency <= 4 || (device.deviceMemory ?? Infinity) <= 4;
}

export function quality(saver: boolean, phone: boolean) {
  if (saver) return { shadow: 1024, treeStep: 6, pixelRatio: 1, people: false };
  return {
    shadow: phone ? 2048 : 4096,
    treeStep: phone ? 2 : 1,
    pixelRatio: phone ? 1.75 : 2,
    people: true,
  };
}

/** A slow camera flight reveals a struggling GPU even on a many-core device.
 * Ignore pauses between flights, background tabs and occasional shader compilation. */
export function watchFlight() {
  let last = 0;
  let frames = 0;
  let slow = 0;
  return (now: number, flying: boolean) => {
    const interval = now - last;
    last = flying ? now : 0;
    if (!flying || interval > 500) {
      frames = slow = 0;
      return false;
    }
    if (interval > 50) slow++;
    if (++frames < 24) return false;
    const struggling = slow >= 18;
    frames = slow = 0;
    return struggling;
  };
}
