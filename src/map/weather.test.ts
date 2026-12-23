import { expect, it } from "vitest";
import { readWeather, weatherLabel } from "./weather";
import { lookAt, weatherLook } from "./sky";

const report = (weather_code: unknown, temperature_2m: unknown = 2) =>
  readWeather({ current: { weather_code, temperature_2m, cloud_cover: 65 } });

it.each([[3, "clouds"], [48, "fog"], [61, "rain"], [95, "rain"], [73, "snow"], [86, "snow"]])(
  "changes the sky and direct light for WMO code %i", (code, condition) => {
    const observation = report(code)!;
    expect(observation.conditions).toBe(condition);
    expect(weatherLabel(observation)).toContain("2 °C");
    const sky = weatherLook(22, observation);
    expect(sky.power).toBeLessThan(lookAt(22).power);
    expect(sky.horizon).not.toEqual(lookAt(22).horizon);
  },
);

it("uses the original light when a report is absent or malformed", () => {
  for (const data of [readWeather(null), report(999), report(0, null), report(0, Number.NaN)]) {
    expect(data).toBeUndefined();
    expect(weatherLook(22, data)).toEqual(lookAt(22));
  }
});
