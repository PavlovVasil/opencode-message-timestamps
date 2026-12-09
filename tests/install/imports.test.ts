import { expect, test } from "bun:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

function walk(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory)) {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) {
      files.push(...walk(path));
    } else if (path.endsWith(".ts")) {
      files.push(path);
    }
  }
  return files;
}

test("relative imports in src end with .js", () => {
  const root = join(import.meta.dir, "..", "..", "src");
  const offenders: string[] = [];
  for (const file of walk(root)) {
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(/from\s+"(\.{1,2}\/[^"]+)"/g)) {
      const specifier = match[1];
      if (!specifier.endsWith(".js")) {
        offenders.push(`${file}: ${specifier}`);
      }
    }
  }
  expect(offenders).toEqual([]);
});
