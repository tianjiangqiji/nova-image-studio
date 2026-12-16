const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('plugin outputs default TTL is 12h and cleanupExpired removes old files only', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yaoxing-outputs-'));
  const prevDir = process.env.NOVA_PLUGIN_OUTPUT_DIR;
  const prevHours = process.env.NOVA_PLUGIN_OUTPUT_TTL_HOURS;
  const prevMs = process.env.NOVA_PLUGIN_OUTPUT_TTL_MS;

  process.env.NOVA_PLUGIN_OUTPUT_DIR = tempDir;
  delete process.env.NOVA_PLUGIN_OUTPUT_TTL_HOURS;
  delete process.env.NOVA_PLUGIN_OUTPUT_TTL_MS;

  const modulePath = require.resolve('../plugin-runtime/outputs');
  delete require.cache[modulePath];

  try {
    const outputs = require(modulePath);
    assert.equal(outputs.DEFAULT_OUTPUT_TTL_MS, 12 * 60 * 60 * 1000);
    assert.equal(outputs.getOutputTtlMs(), 12 * 60 * 60 * 1000);

    const expiredFile = path.join(tempDir, 'expired-video.mp4');
    const freshFile = path.join(tempDir, 'fresh-video.mp4');
    fs.writeFileSync(expiredFile, 'old');
    fs.writeFileSync(freshFile, 'new');

    const thirteenHoursAgo = new Date(Date.now() - 13 * 60 * 60 * 1000);
    fs.utimesSync(expiredFile, thirteenHoursAgo, thirteenHoursAgo);

    outputs.cleanupExpired();

    assert.equal(fs.existsSync(expiredFile), false, 'expired file should be deleted');
    assert.equal(fs.existsSync(freshFile), true, 'fresh file should be retained');
  } finally {
    delete require.cache[modulePath];
    if (prevDir === undefined) delete process.env.NOVA_PLUGIN_OUTPUT_DIR;
    else process.env.NOVA_PLUGIN_OUTPUT_DIR = prevDir;
    if (prevHours === undefined) delete process.env.NOVA_PLUGIN_OUTPUT_TTL_HOURS;
    else process.env.NOVA_PLUGIN_OUTPUT_TTL_HOURS = prevHours;
    if (prevMs === undefined) delete process.env.NOVA_PLUGIN_OUTPUT_TTL_MS;
    else process.env.NOVA_PLUGIN_OUTPUT_TTL_MS = prevMs;
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
