import { BackSide, Color, MathUtils, Mesh, ShaderMaterial, SphereGeometry, Vector3 } from "three";
import type { Weather } from "./weather";
import type { Sun } from "./sun";

const colors = ["top", "horizon", "below", "light", "fillSky", "fillGround"] as const;
const numbers = ["power", "fill", "environment", "night"] as const;
export type Look = Record<(typeof colors)[number], Color> & Record<(typeof numbers)[number], number>;
type Key = Record<(typeof colors)[number], string> & Record<(typeof numbers)[number], number> & { altitude: number };

/*
How the town looks at a given height of the sun. Everything between two rows is mixed.
*/
const keys: Key[] = [
  { altitude: -10, top: "#050916", horizon: "#1b2450", below: "#080d1c", light: "#8ea8ff", power: 1.5, fillSky: "#7f93e6", fillGround: "#2a3350", fill: 2.4, environment: 0.7, night: 1 },
  { altitude: -4, top: "#16254f", horizon: "#b0668a", below: "#171d38", light: "#ff9a6a", power: 0, fillSky: "#8f95dc", fillGround: "#4a4460", fill: 2.9, environment: 0.4, night: 0.62 },
  { altitude: 0, top: "#2c4a86", horizon: "#f0966c", below: "#2a2f50", light: "#ff8d4d", power: 1.7, fillSky: "#a9b2ea", fillGround: "#7a6660", fill: 2.3, environment: 0.22, night: 0.2 },
  { altitude: 6, top: "#3767a8", horizon: "#f3c39a", below: "#34436a", light: "#ffbd80", power: 3.1, fillSky: "#bccdf8", fillGround: "#8b7c68", fill: 1.7, environment: 0.13, night: 0 },
  { altitude: 22, top: "#2f6fb8", horizon: "#a9c9e8", below: "#3d5379", light: "#ffdcae", power: 3.6, fillSky: "#c4d6ff", fillGround: "#8b8168", fill: 1.55, environment: 0.1, night: 0 },
  { altitude: 60, top: "#2a68b6", horizon: "#a6caec", below: "#41587f", light: "#fff0d8", power: 3.5, fillSky: "#c9dcff", fillGround: "#8b8668", fill: 1.55, environment: 0.1, night: 0 },
];

export function lookAt(altitude: number): Look {
  const next = Math.max(1, keys.findIndex((key) => key.altitude > altitude));
  const [a, b] = altitude >= 60 ? [keys[4], keys[5]] : [keys[next - 1], keys[next]];
  const mix = MathUtils.clamp((altitude - a.altitude) / (b.altitude - a.altitude), 0, 1);
  const color = (name: (typeof colors)[number]) => new Color(a[name]).lerp(new Color(b[name]), mix);
  const number = (name: (typeof numbers)[number]) => MathUtils.lerp(a[name], b[name], mix);
  return {
    top: color("top"), horizon: color("horizon"), below: color("below"), light: color("light"),
    fillSky: color("fillSky"), fillGround: color("fillGround"),
    power: number("power"), fill: number("fill"), environment: number("environment"), night: number("night"),
  };
}

/** Reduce direct sunlight and diffuse the sky without brightening the night. */
export function weatherLook(altitude: number, weather?: Weather) {
  const look = lookAt(altitude);
  if (!weather) return look;
  const { clouds, conditions } = weather;
  const cover = Math.max(clouds, { clear: 0, clouds: 0.4, rain: 0.8, snow: 0.9, fog: 1 }[conditions]);
  const grey = new Color(conditions === "rain" ? "#8794a2" : conditions === "snow" ? "#e4ecf7" : "#b9c3cf")
    .multiplyScalar(1 - 0.93 * look.night);
  look.top.lerp(grey, cover * 0.85);
  look.horizon.lerp(grey, cover);
  look.below.lerp(grey, cover * 0.75);
  look.fillSky.lerp(new Color("#ccd7e4"), cover * 0.65);
  look.fill += cover * (1 - look.night) * (conditions === "snow" ? 1.3 : 0.65);
  look.power *= 1 - cover * 0.88;
  return look;
}

const moon = new Vector3(0.5, 0.75, -0.35).normalize();
/**
Towards the sun, or the moon once the sun is well down. Shadows stop growing at three degrees.
*/
export function lightDirection({ altitude, azimuth }: Sun) {
  if (altitude < -4) return moon.clone();
  return new Vector3().setFromSphericalCoords(1, MathUtils.degToRad(90 - Math.max(3, altitude)), MathUtils.degToRad(180 - azimuth));
}

export function createSky() {
  const material = new ShaderMaterial({
    side: BackSide,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      top: { value: new Color() },
      horizon: { value: new Color() },
      below: { value: new Color() },
      glow: { value: new Color() },
      sun: { value: new Vector3(0, 1, 0) },
      stars: { value: 0 },
    },
    vertexShader: "varying vec3 v; void main() { v = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: /* glsl */ `
      varying vec3 v;
      uniform vec3 top; uniform vec3 horizon; uniform vec3 below; uniform vec3 glow; uniform vec3 sun; uniform float stars;
      void main() {
        vec3 d = normalize(v);
        float h = d.y;
        vec3 color = mix(horizon, top, pow(smoothstep(0.0, 0.6, h), 0.6));
        color = mix(color, below, smoothstep(0.0, -0.32, h));
        float near = max(0.0, dot(d, sun));
        // The haze around the sun hugs the horizon.
        color += glow * (pow(near, 6.0) * 0.22 + pow(near, 90.0) * 0.4) * smoothstep(-0.3, 0.05, h);
        color += glow * smoothstep(0.99985, 0.99992, near) * 3.0 * step(0.0, h);
        vec3 cell = floor(d * 190.0);
        float twinkle = fract(sin(dot(cell, vec3(12.98, 78.23, 37.72))) * 43758.5453);
        float dot3 = 1.0 - smoothstep(0.08, 0.42, length(fract(d * 190.0) - 0.5));
        color += vec3(0.8, 0.88, 1.0) * step(0.9965, twinkle) * dot3 * stars * smoothstep(0.02, 0.2, h);
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const dome = new Mesh(new SphereGeometry(1, 48, 32), material);
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  return {
    dome,
    set(look: Look, sun: Sun, clouds = 0) {
      const { top, horizon, below, glow, sun: direction, stars } = material.uniforms;
      top.value.copy(look.top);
      horizon.value.copy(look.horizon);
      below.value.copy(look.below);
      glow.value.copy(look.light).multiplyScalar(sun.altitude > -4 ? Math.min(1, look.power / 2) * (1 - 0.75 * MathUtils.smoothstep(sun.altitude, 5, 18)) : 0);
      direction.value.setFromSphericalCoords(1, MathUtils.degToRad(90 - sun.altitude), MathUtils.degToRad(180 - sun.azimuth));
      stars.value = MathUtils.smoothstep(-sun.altitude, 5, 10) * (1 - clouds);
    },
    dispose() {
      dome.geometry.dispose();
      material.dispose();
    },
  };
}
