// -----------------------------------------------------------------------------
// Build and push the integration image to a registry, with the manifest baked
// into the `io.gladysassistant.manifest` label. Multi-arch (amd64 + arm64),
// like the images already published on GHCR.
//
//   docker login ghcr.io -u <user>          # once, with a write token
//   npm run publish:image                   # uses manifest.docker_image
//   npm run publish:image -- me/huawei:1.13.0 # explicit tag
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
const windowsArg = (value) => `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
const args = [
  'buildx',
  'build',
  '--platform',
  'linux/amd64,linux/arm64',
  '--push',
  '--label',
  isWindows ? windowsArg(label) : label,
  '-t',
  image,
  root,
];

console.log(`Building and pushing ${image} (amd64 + arm64) with a verified manifest label...`);
const result = spawnSync('docker', args, {
  stdio: 'inherit',
  cwd: root,
  windowsVerbatimArguments: isWindows,
});
if (result.error) {
  console.error(`Unable to run docker: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
