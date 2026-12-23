import { BufferAttribute, BufferGeometry, Color, Mesh, ShaderMaterial, Vector3 } from "three";
import { lift, type Alps } from "./alps";
import { distanceToOutline } from "./overview";
import { distanceTo, towns } from "./towns";
import type { Look } from "./sky";

/**
Snow reaches the valley in January and hides on the summits in August.
*/
const snowLine = (day: Date) => 1650 - 950 * Math.cos(((day.getMonth() + day.getDate() / 31 - 1) / 12) * 2 * Math.PI);

function surface({ columns, rows, step, left, south, heights }: Alps) {
  const position = new Float32Array(columns * rows * 3);
  // The Alps exaggerate altitude. Fade them out before they could rise
  // through the actual valley terrain. Compute this once on the 250 m grid.
  const clearance = new Float32Array(columns * rows).fill(1600);
  const index: number[] = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < columns; i++) {
      const n = j * columns + i;
      const x = left + i * step;
      const y = south + j * step;
      position.set([x, heights[n] * lift, -y], n * 3);
      for (const town of towns) {
        if (distanceTo(town, x, y) >= clearance[n]) continue;
        clearance[n] = Math.min(clearance[n], distanceToOutline(town.key, x, y));
      }
      if (i && j) index.push(n - columns - 1, n - columns, n - 1, n - columns, n, n - 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(position, 3));
  geometry.setAttribute("clearance", new BufferAttribute(clearance, 1));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

export function createAlps(data: Alps, day: Date) {
  const material = new ShaderMaterial({
    transparent: true,
    toneMapped: false,
    uniforms: {
      sun: { value: new Vector3() },
      light: { value: new Color() },
      ambient: { value: new Color() },
      haze: { value: new Color() },
      snow: { value: snowLine(day) - data.base },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal2; varying vec3 vWorld; varying float vFar; varying float vClearance;
      attribute float clearance;
      void main() {
        vClearance = clearance;
        vNormal2 = normal;
        vWorld = position;
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        vFar = length(view.xyz);
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vNormal2; varying vec3 vWorld; varying float vFar; varying float vClearance;
      uniform vec3 sun; uniform vec3 light; uniform vec3 ambient; uniform vec3 haze; uniform float snow;
      void main() {
        vec3 n = normalize(vNormal2);
        float height = vWorld.y / ${lift.toFixed(1)};
        float rough = sin(vWorld.x * 0.004) * sin(vWorld.z * 0.0053) * 90.0;
        vec3 color = mix(vec3(0.035, 0.07, 0.035), vec3(0.24, 0.23, 0.22), smoothstep(950.0, 1350.0, height + rough));
        float white = smoothstep(-120.0, 260.0, height + rough - snow) * smoothstep(0.35, 0.75, n.y);
        color = mix(color, vec3(0.86, 0.9, 0.97), white);
        color *= ambient + light * max(0.0, dot(n, sun));
        color = mix(color, haze, 1.0 - exp(-vFar / 95000.0));
        float shown = smoothstep(400.0, 1300.0, vClearance) * smoothstep(20.0, 420.0, height);
        // Invisible ground must not hide what lies below the town.
        if (shown < 0.01) discard;
        gl_FragColor = vec4(color, shown);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(surface(data), material);
  mesh.renderOrder = -5;
  return {
    mesh,
    set(look: Look, direction: Vector3) {
      const { sun, light, ambient, haze } = material.uniforms;
      sun.value.copy(direction);
      light.value.copy(look.light).multiplyScalar(look.power * 0.36);
      ambient.value.copy(look.fillSky).multiplyScalar(0.62 - look.night * 0.55);
      haze.value.copy(look.horizon).lerp(look.top, 0.3);
    },
    dispose() {
      mesh.geometry.dispose();
      material.dispose();
    },
  };
}
