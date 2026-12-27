import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createCity, projectPoint } from "../web/src/three/city.js";

test("projection maps longitude east to +x and latitude north to -z", () => {
  const center = { lat: 37.765, lng: -122.42 };
  const projected = projectPoint({ lat: center.lat + 0.001, lon: center.lng + 0.001 }, center);
  assert.ok(projected.x > 87 && projected.x < 89);
  assert.ok(projected.z < -110 && projected.z > -111);
});

test("projection leaves the center at the origin", () => {
  const center = { lat: 37.765, lng: -122.42 };
  const projected = projectPoint({ lat: center.lat, lon: center.lng }, center);
  assert.equal(projected.x, 0);
  assert.equal(projected.z, 0);
});

test("postcard captures show every proposal immediately and retain the crash marker", (t) => {
  const sample = JSON.parse(readFileSync(new URL("../sample/16th-and-mission.json", import.meta.url)));
  const city = createCity(sample);
  t.after(() => city.dispose());
  const rim = city.root.children[0].children.find((mesh) => mesh.geometry?.type === "TorusGeometry");
  assert.equal(rim.material.color.getHex(), 0xb64c3e);
  city.setRemodeled(true);
  assert.equal(city.remodeled.children.length, 3);
  assert.ok(city.remodeled.children.every((prop) => prop.scale.x < 0.01));
  city.setRemodeled(true, { instant: true });
  for (const time of [0, performance.now(), performance.now() + 500]) {
    city.animate(time);
    assert.ok(city.remodeled.children.every((prop) => prop.scale.x === 1));
    assert.equal(rim.material.color.getHex(), 0xb64c3e);
  }
  city.setRemodeled(false, { instant: true });
  assert.ok(city.today.visible && !city.remodeled.visible);
  assert.equal(rim.material.color.getHex(), 0xb64c3e);
});
