// Copies the worker app's web bundle from the sibling tsg-workforce-pilot repo into
// worker-web/ here, so the backend can serve it at /worker (see src/server.js). Run this
// after any change to tsg-workforce-pilot/www, then commit + deploy this repo as usual -
// unlike the native app there is no separate OTA release step for this surface.
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '../../tsg-workforce-pilot/www');
const DEST = path.join(__dirname, '../worker-web');

if (!fs.existsSync(SRC)) {
  console.error(`Source not found: ${SRC}\nExpected tsg-workforce-pilot to be checked out next to this repo.`);
  process.exit(1);
}

fs.rmSync(DEST, { recursive: true, force: true });
fs.cpSync(SRC, DEST, { recursive: true });
console.log(`Synced ${SRC} -> ${DEST}`);
