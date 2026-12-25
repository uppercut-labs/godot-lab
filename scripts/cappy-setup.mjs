import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Settings, read from the environment:
 * GODOT_BIN                    the Godot executable (default: godot on PATH)
 * GODOT_LAB_WINDOW_EXECUTABLE  the file name of the program that owns the game window, for example
 *                              Godot_v4.7.2-stable_win64.exe. Unset, the window's title alone picks it.
 */
export async function setup({ headless = false, automation = false, output = "cappy.config.json", env = process.env } = {}) {
  const config = JSON.parse(await readFile(path.join(root, "cappy.config.example.json"), "utf8"));
  // Cappy runs its own portable OBS only on Windows; elsewhere it uses the OBS that is installed.
  if (process.platform !== "win32") delete config.obs.portable;
  config.game.command = env.GODOT_BIN || (process.platform === "win32" ? (headless ? "godot_console.exe" : "godot.exe") : "godot");
  config.game.args = [...(headless ? ["--headless"] : []), "--path", path.join(root, "game")];
  if (!headless) config.game.args.push("--position", "120,120");
  if (automation) config.game.args.push("--", "--automation");
  if (!headless && process.platform === "win32") {
    config.game.args = [path.join(root, "scripts/cappy-game.mjs"), config.game.command, ...config.game.args];
    config.game.command = process.execPath;
  }
  if (env.GODOT_LAB_WINDOW_EXECUTABLE) {
    for (const preset of Object.values(config.presets)) preset.recorder.window.executable = env.GODOT_LAB_WINDOW_EXECUTABLE;
  }
  await writeFile(path.join(root, output), `${JSON.stringify(config, null, 2)}\n`);
  return config;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await setup({ headless: process.argv.includes("--headless"), automation: process.argv.includes("--automation") });
  console.log("Wrote ignored local cappy.config.json. Run npm run cappy -- scenarios --json.");
}
