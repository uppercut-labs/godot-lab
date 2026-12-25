import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { cappy } from "./cappy-cli.mjs";
import { root, setup } from "./cappy-setup.mjs";

const scenario = process.argv[2] || "motion";
assert.ok(["motion", "physics", "navigation", "materials", "audio", "persistence"].includes(scenario), "Choose a registered lab id");
const config = "cappy.capture.local.json";
await setup({ automation: true, output: config });
await mkdir(path.join(root, ".artifacts"), { recursive: true });
// Only the signal chamber makes a sound, so only its preset fails on a silent recording.
const result = await cappy(["run", scenario, "--preset", scenario === "audio" ? "lab-sound" : "lab"], config);
assert.equal(result.state, "succeeded", "A capture must finish with verified artifacts");
const manifest = JSON.parse(await readFile(path.join(root, ".cappy", result.manifest), "utf8"));
const master = manifest.artifacts.find(artifact => artifact.role === "master");
const frame = manifest.artifacts.find(artifact => artifact.role === "frame");
assert.ok(master && frame, "Capture must have an OBS master and a frame from it");
await writeFile(path.join(root, `.artifacts/capture-${scenario}.json`), `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify({ captureId: result.captureId, state: result.state, scenario, manifest: result.manifest, master: { path: master.path, durationMs: master.durationMs, bytes: master.bytes, sha256: master.sha256 }, frame: frame.path, proof: result.events.find(event => event.type === "LAB_PROOF")?.payload, videoCheck: manifest.videoCheck }, null, 2));
