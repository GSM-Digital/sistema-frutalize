import assert from "node:assert/strict";
import test from "node:test";
import {
  haversineMeters,
  nextTimeClockEntryType,
  validateTimeClockRadius,
} from "../src/lib/time-clock/geo";

test("haversine devolve zero no mesmo ponto e cerca de 50 m em deslocamento curto", () => {
  assert.equal(haversineMeters(-23.55, -46.63, -23.55, -46.63), 0);
  const fiftyMetersNorth = haversineMeters(-23.55, -46.63, -23.54955, -46.63);
  assert.ok(fiftyMetersNorth > 45 && fiftyMetersNorth < 55);
});

test("a validação de raio bloqueia GPS ausente, local sem calibração e distância acima de 50 m", () => {
  const uncalibrated = validateTimeClockRadius({
    latitude: -23.55,
    longitude: -46.63,
    siteLatitude: null,
    siteLongitude: null,
  });
  assert.equal(uncalibrated.ok, false);
  assert.match(uncalibrated.message, /calibrada/);

  const missingGps = validateTimeClockRadius({
    latitude: null,
    longitude: null,
    siteLatitude: -23.55,
    siteLongitude: -46.63,
  });
  assert.equal(missingGps.ok, false);
  assert.match(missingGps.message, /localização/);

  const inside = validateTimeClockRadius({
    latitude: -23.55,
    longitude: -46.63,
    siteLatitude: -23.55,
    siteLongitude: -46.63,
    radiusMeters: 50,
  });
  assert.equal(inside.ok, true);

  const outside = validateTimeClockRadius({
    latitude: -23.551,
    longitude: -46.63,
    siteLatitude: -23.55,
    siteLongitude: -46.63,
    radiusMeters: 50,
    locationName: "Frutalize",
  });
  assert.equal(outside.ok, false);
  assert.equal(
    outside.message,
    "Você precisa estar na Frutalize para bater o ponto.",
  );
  assert.doesNotMatch(outside.message, /\d/);
  assert.ok((outside.distanceMeters ?? 0) > 50);
});

test("a próxima batida segue a sequência do dia", () => {
  assert.equal(nextTimeClockEntryType([]), "entrada");
  assert.equal(nextTimeClockEntryType(["entrada"]), "saida_intervalo");
  assert.equal(
    nextTimeClockEntryType(["entrada", "saida_intervalo"]),
    "volta_intervalo",
  );
  assert.equal(
    nextTimeClockEntryType(["entrada", "saida_intervalo", "volta_intervalo"]),
    "saida",
  );
  assert.equal(
    nextTimeClockEntryType([
      "entrada",
      "saida_intervalo",
      "volta_intervalo",
      "saida",
    ]),
    null,
  );
  assert.equal(nextTimeClockEntryType(["entrada", "saida"]), null);
});
