'use strict';

const { Input, FilePathSource, MP4, QTFF, WEBM, MP3, WAVE, OGG, ADTS, FLAC } = require('mediabunny');

async function readMediaDuration(filePath) {
  const input = new Input({
    source: new FilePathSource(filePath),
    formats: [MP4, QTFF, WEBM, MP3, WAVE, OGG, ADTS, FLAC],
  });
  try {
    const options = { skipLiveWait: true };
    const [end, start] = await Promise.all([
      input.computeDuration(undefined, options),
      input.getFirstTimestamp(undefined, options),
    ]);
    return end - start;
  } finally {
    input.dispose();
  }
}

module.exports = { readMediaDuration };
