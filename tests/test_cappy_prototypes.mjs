import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { readFile, rm } from "node:fs/promises";
import path from "node:path";
import { sessionState, succeeded } from "../scripts/cappy-cli.mjs";
import { bundlePath, parseOptions, validateCapture } from "../scripts/cappy_prototypes.mjs";
import { root, setup } from "../scripts/cappy-setup.mjs";

const VERSION = "2.0.0";

function captureFixture() {
  const result = { captureId: "capture", state: "succeeded", events: [{ type: "LAB_PROOF", payload: { lab: "LAB-013", passed: true } }] };
  const master = { role: "master", path: "captures/capture/master.mkv", bytes: 1000, sha256: "a".repeat(64), durationMs: 3000, width: 1920, height: 1080, source: { tool: "obs" } };
  const manifest = { status: "succeeded", identity: { captureId: "capture", source: { scenarioId: "lab-013" } }, build: { cappyVersion: VERSION }, artifacts: [master], videoCheck: { black: { verdict: "passed" }, frozen: { verdict: "passed" }, sound: { verdict: "off" } } };
  return { result, master, manifest };
}

test("CLI modes are explicit and malformed options cannot default to capture", () => {
  assert.deepEqual(parseOptions([]), { mode: "capture", help: false });
  assert.deepEqual(parseOptions(["--discovery-only"]), { mode: "discovery", help: false });
  assert.equal(parseOptions(["-h"]).help, true);
  for (const args of [["--unknown"], ["lab-013"], ["--probe-only"], ["--discovery-only", "--discovery-only"]]) {
    assert.throws(() => parseOptions(args));
  }
});

test("help exits without game launch or changing capture evidence", () => {
  const evidence = fileURLToPath(new URL("../.artifacts/cappy-prototypes.json", import.meta.url));
  const before = existsSync(evidence) ? statSync(evidence).mtimeMs : null;
  const script = fileURLToPath(new URL("../scripts/cappy_prototypes.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [script, "--help"], { encoding: "utf8", timeout: 3000 });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Usage:/);
  assert.match(result.stdout, /--discovery-only/);
  assert.match(result.stdout, /no OBS recording/);
  assert.doesNotMatch(result.stdout, /LIVE_API|owned_game_started/);
  assert.equal(existsSync(evidence) ? statSync(evidence).mtimeMs : null, before);
});

test("results and sessions are read in the form of Cappy 2 and of Cappy 1", () => {
  assert.equal(succeeded({ schemaVersion: 2, kind: "succeeded" }), true);
  assert.equal(succeeded({ schemaVersion: 2, kind: "failed" }), false);
  assert.equal(succeeded({ schemaVersion: 1, ok: true }), true);
  assert.equal(succeeded({ schemaVersion: 1, ok: false }), false);
  assert.equal(sessionState({ state: { kind: "completed", endedAt: "2026-01-01T00:00:00.000Z" } }), "completed");
  assert.equal(sessionState({ status: "cancelled" }), "cancelled");
});

async function configured(env) {
  const output = "cappy.settings-test.local.json";
  try {
    await setup({ output, env });
    return JSON.parse(await readFile(path.join(root, output), "utf8"));
  } finally { await rm(path.join(root, output), { force: true }); }
}

test("Godot and its window come from settings, with no fixed executable name", async () => {
  const plain = await configured({});
  assert.doesNotMatch(JSON.stringify(plain), /Godot_v/);
  for (const preset of Object.values(plain.presets)) assert.deepEqual(preset.recorder.window, { title: "Godot Lab | Signal Observatory" });
  const named = await configured({ GODOT_BIN: "my-godot", GODOT_LAB_WINDOW_EXECUTABLE: "my-godot.exe" });
  assert.ok([named.game.command, ...named.game.args].includes("my-godot"));
  for (const preset of Object.values(named.presets)) assert.equal(preset.recorder.window.executable, "my-godot.exe");
});

test("every preset records Cappy's own scene in its portable OBS and checks the video", async () => {
  const { obs, presets } = await configured({});
  assert.deepEqual(obs, { portable: true, scene: "Godot Lab" });
  for (const [name, preset] of Object.entries(presets)) {
    assert.equal(preset.recorder.managed, true, name);
    assert.ok(preset.check, name);
    assert.notEqual(preset.check.black, false, name);
    assert.notEqual(preset.check.frozen, false, name);
    assert.equal(preset.check.sound !== false, name === "lab-sound", `${name}: only the signal chamber has sound`);
  }
});

test("media path never escapes official managed bundle", () => {
  assert.ok(bundlePath("captures/example/master.mkv").endsWith("master.mkv"));
  for (const value of ["../outside.mkv", "/absolute.mkv", "C:/private.mkv", "captures\\escape.mkv", "captures/./master.mkv", "captures//master.mkv"]) {
    assert.throws(() => bundlePath(value));
  }
});

test("verified provider master and real scenario proof required together", () => {
  const fixture = captureFixture();
  assert.equal(validateCapture(fixture.result, fixture.manifest, "LAB-013", VERSION).proof.passed, true);
  fixture.result.events[0].payload.passed = false;
  assert.throws(() => validateCapture(fixture.result, fixture.manifest, "LAB-013", VERSION));
});

test("wrong scenario, non-provider master and recording budget fail", () => {
  const fixture = captureFixture();
  assert.throws(() => validateCapture(fixture.result, fixture.manifest, "LAB-007", VERSION));
  assert.throws(() => validateCapture(fixture.result, fixture.manifest, "LAB-013", "1.0.0"));
  fixture.manifest.videoCheck.frozen.verdict = "failed";
  assert.throws(() => validateCapture(fixture.result, fixture.manifest, "LAB-013", VERSION));
  fixture.manifest.videoCheck.frozen.verdict = "passed";
  fixture.master.source.tool = "ffmpeg";
  assert.throws(() => validateCapture(fixture.result, fixture.manifest, "LAB-013", VERSION));
  fixture.master.source.tool = "obs";
  fixture.master.durationMs = 60000;
  assert.throws(() => validateCapture(fixture.result, fixture.manifest, "LAB-013", VERSION));
  fixture.master.durationMs = 3000;
  fixture.master.bytes = 500 * 1024 * 1024;
  assert.throws(() => validateCapture(fixture.result, fixture.manifest, "LAB-013", VERSION));
});
