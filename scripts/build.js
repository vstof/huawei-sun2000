// -----------------------------------------------------------------------------
// Build the integration image with the manifest baked into it.
//
// Gladys installs an integration "by image" (dev mode) by reading the manifest
// from the image label `io.gladysassistant.manifest` — a plain `docker build`
// would produce an image Gladys refuses with MANIFEST_NOT_FOUND.
//
//   npm run build:image              # builds manifest.docker_image
//   node scripts/build.js me/huawei:1.13.0
//
// Windows: the JSON contains double quotes (and spaces). Letting the shell or
// cmd.exe re-interpret them silently strips the quotes around bare words,
// producing a label that Gladys refuses with INVALID_MANIFEST. We escape the
// argument ourselves and CHECK the built label afterwards, so a broken image
// can never leave this script unnoticed.
// -----------------------------------------------------------------------------

import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const MANIFEST_LABEL = 'io.gladysassistant.manifest';
const root = fileURLToPath(new URL('..', import.meta.url));
const isWindows = process.platform === 'win32';

const manifest = JSON.parse(readFileSync(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'));
const image = process.argv[2] || manifest.docker_image;
const label = `${MANIFEST_LABEL}=${JSON.stringify(manifest)}`;
// For CreateProcess on Windows: backslashes first, then quotes (the order
// matters), and quote the whole argument so spaces in the texts survive.
const windowsArg = (value) => `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
const args = ['build', '--label', isWindows ? windowsArg(label) : label, '-t', image, root];

console.log(`Building ${image} (${MANIFEST_LABEL} from gladys-assistant-integration.json)...`);
const result = spawnSync('docker', args, {
  stdio: 'inherit',
  cwd: root,
  windowsVerbatimArguments: isWindows,
});

if (result.error) {
  console.error(`Unable to run docker: ${result.error.message}`);
  console.error('Is the container engine running (Rancher Desktop / Docker Desktop) ?');
  process.exit(1);
}
if (result.status !== 0) {
  process.exit(result.status);
}

// Verify what is actually in the image: the shell may have mangled the JSON.
const inspect = spawnSync('docker', ['image', 'inspect', image, '--format', '{{json .Config.Labels}}'], {
  encoding: 'utf8',
});
if (inspect.status !== 0) {
  console.warn(`Built ${image}, but could not inspect its labels: ${inspect.stderr?.trim() ?? 'unknown error'}`);
  process.exit(0);
}
try {
  const labels = JSON.parse(inspect.stdout);
  JSON.parse(labels[MANIFEST_LABEL]);
  console.log(`${MANIFEST_LABEL} verified as valid JSON.`);
} catch (error) {
  console.error(`${MANIFEST_LABEL} is NOT valid JSON in ${image}: ${error.message}`);
  console.error('Gladys would refuse the install with INVALID_MANIFEST. Rebuild from a plain shell (not PowerShell string interpolation).');
  process.exit(1);
}
