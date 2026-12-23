import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export function getFixture(name, swiftFile) {
  if (process.env.SWIFTUI_LIVE !== "1") {
    return JSON.parse(readFileSync(new URL(`../test/fixtures/${name}`, import.meta.url), "utf8"));
  }

  const source = fileURLToPath(new URL(swiftFile, import.meta.url));
  const output = execFileSync("xcrun", ["--sdk", "macosx", "swift", source], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
  return JSON.parse(output);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.platform !== "darwin") {
    console.error("Live SwiftUI comparisons require macOS 14+ and the Swift command line tools. Run npm test to use saved fixtures.");
    process.exitCode = 1;
  } else {
    const result = spawnSync(process.execPath, [
      "--test", "test/spring-reference.test.mjs", "test/geometry.test.mjs", "test/interaction-reference.test.mjs",
    ], {
      cwd: new URL("../", import.meta.url),
      env: { ...process.env, SWIFTUI_LIVE: "1" },
      stdio: "inherit",
    });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  }
}
