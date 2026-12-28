import assert from "node:assert/strict";
import test from "node:test";
import {
  isGetUserMediaAvailable,
  shouldRetryTimeClockCamera,
  timeClockCameraConstraints,
  timeClockCameraErrorMessage,
  timeClockCameraFacingMode,
} from "../src/lib/time-clock/live-photo";

test("a câmera do ponto pede a frontal e só usa getUserMedia quando existe", () => {
  assert.equal(timeClockCameraFacingMode, "user");
  assert.deepEqual(timeClockCameraConstraints().video, {
    facingMode: { ideal: "user" },
    width: { ideal: 1280 },
    height: { ideal: 720 },
  });
  assert.equal(isGetUserMediaAvailable(null), false);
  assert.equal(isGetUserMediaAvailable({}), false);
  assert.equal(
    isGetUserMediaAvailable({ getUserMedia: async () => undefined }),
    true,
  );
});

test("erros de câmera viram mensagem clara em português", () => {
  assert.match(
    timeClockCameraErrorMessage({ name: "NotAllowedError" }),
    /bloqueada/,
  );
  assert.match(
    timeClockCameraErrorMessage({ name: "NotFoundError" }),
    /Nenhuma câmera/,
  );
  assert.match(
    timeClockCameraErrorMessage({ name: "NotReadableError" }),
    /outro aplicativo/,
  );
  assert.match(timeClockCameraErrorMessage({ name: "SecurityError" }), /HTTPS/);
  assert.equal(
    shouldRetryTimeClockCamera({ name: "OverconstrainedError" }),
    true,
  );
  assert.equal(shouldRetryTimeClockCamera({ name: "NotAllowedError" }), false);
});
