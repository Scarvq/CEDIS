import assert from "node:assert/strict";
import {
  chmod,
  cp,
  lstat,
  mkdtemp,
  readdir,
  realpath,
  rename,
  rm,
} from "node:fs/promises";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";

const targetArgument = process.argv[2];
assert(
  targetArgument,
  "Usage: node deploy/preview/package.mjs <new-directory>",
);
const target = resolve(targetArgument);
const source = await realpath(".next/standalone");

function within(parent, item) {
  const location = relative(parent, item);
  return (
    !isAbsolute(location) &&
    location !== ".." &&
    !location.startsWith(".." + sep)
  );
}

async function verifyTree(root) {
  for (const file of await readdir(root, {
    recursive: true,
    withFileTypes: true,
  })) {
    const pathname = join(file.parentPath, file.name);
    assert(
      !/^\.env(?:\.|$)|\.(?:pem|key|p12|pfx)$/i.test(file.name),
      "Credential-like file in release: " + relative(root, pathname),
    );
    if (file.isSymbolicLink()) {
      assert(
        within(root, await realpath(pathname)),
        "Link leaves release: " + relative(root, pathname),
      );
    }
  }
}

async function expectMissing(path) {
  try {
    await lstat(path);
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }
  throw new Error("Destination already exists: " + path);
}

const targetParent = await realpath(dirname(target));
const output = join(targetParent, basename(target));
assert(
  !within(await realpath(".next"), output),
  "Stage outside the build directory",
);
await expectMissing(output);
assert(
  (await lstat(join(source, "server.js"))).isFile(),
  "Missing standalone entry point",
);
await verifyTree(source);
await verifyTree(await realpath("public"));
await verifyTree(await realpath(".next/static"));
assert(
  !(await readdir(".next/static", { recursive: true })).some((name) =>
    name.endsWith(".map"),
  ),
  "Public browser source map in release",
);

const staging = await mkdtemp(join(targetParent, ".cedis-preview-"));
let published = false;
try {
  const preserveLinks = { recursive: true, verbatimSymlinks: true };
  await cp(source, staging, preserveLinks);
  await cp("public", join(staging, "public"), preserveLinks);
  await cp(".next/static", join(staging, ".next/static"), preserveLinks);
  await verifyTree(staging);
  await chmod(staging, 0o755);
  await expectMissing(output);
  await rename(staging, output);
  published = true;
  console.log("Created standalone preview package at " + output);
} finally {
  if (!published) await rm(staging, { recursive: true, force: true });
}
