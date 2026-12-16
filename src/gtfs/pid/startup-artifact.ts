import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { deserialize, serialize } from "node:v8";

const hash = (key: string) => createHash("sha256").update(key).digest("hex");

// Local, disposable projections. Bind the bytes to the inputs as well as the
// filename so copying a valid file to another snapshot cannot change routing.
export function startupArtifact<T>(
  directory: string,
  inputs: readonly unknown[],
) {
  const key = hash(JSON.stringify(inputs));
  const path = join(directory, key + ".bin");
  const checksum = (data: Buffer) =>
    createHash("sha256").update(key).update(data).digest();
  return {
    key,
    async read(): Promise<T | undefined> {
      try {
        const file = await readFile(/* turbopackIgnore: true */ path);
        const data = file.subarray(32);
        if (!checksum(data).equals(file.subarray(0, 32))) return;
        return deserialize(data) as T;
      } catch {
        // Missing, damaged or incompatible V8 data. Rebuild from source.
        return;
      }
    },
    async write(value: T) {
      const temporary = path + "." + randomUUID() + ".tmp";
      try {
        const data = serialize(value);
        await mkdir(directory, { recursive: true });
        await writeFile(temporary, Buffer.concat([checksum(data), data]));
        await rename(temporary, path);
      } catch {
        // A read-only installation can still serve the verified source.
        await rm(temporary, { force: true }).catch(() => undefined);
      }
    },
  };
}
