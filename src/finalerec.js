// Records the end-of-run cutscene on its own (npm run finale), saved as release/Dead Ground Finale.mp4.
// A harness: main.js only calls it under __HARNESS__ (build.js stubs it out of release builds).
import { playFinale } from './finale.js';
import { wait } from './harness/util.mjs';

async function startRecorder(audio) {
  const id = await window.native.trailerSource();
  const video = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: id, minWidth: 1920, maxWidth: 1920, minHeight: 1080, maxHeight: 1080, maxFrameRate: 60 } },
  });
  // game audio goes only to the recording, so nothing plays through the speakers
  const dest = audio.ctx.createMediaStreamDestination();
  audio.master.disconnect();
  audio.master.connect(dest);
  const stream = new MediaStream([...video.getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const types = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
  const mimeType = types.find((t) => MediaRecorder.isTypeSupported(t));
  const rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 16e6, audioBitsPerSecond: 192e3 });
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.start(1000);
  return {
    rec,
    status: () => `${rec.state} track=${video.getVideoTracks()[0].readyState}${video.getVideoTracks()[0].muted ? ' muted' : ''} chunks=${chunks.length} bytes=${chunks.reduce((a, c) => a + c.size, 0)}`,
    ext: mimeType.startsWith('video/mp4') ? 'mp4' : 'webm',
    async finish() {
      const done = new Promise((r) => (rec.onstop = r));
      rec.stop();
      await done;
      stream.getTracks().forEach((t) => t.stop());
      return new Blob(chunks, { type: mimeType }).arrayBuffer();
    },
  };
}

// The end-of-story cutscene on its own (npm run finale), saved as release/Dead Ground Finale.mp4.
export async function recordFinale(app) {
  app.smoke = true;
  const report = { ok: true };
  const stuck = setTimeout(() => window.native.smokeDone({ ok: false, error: 'finale recording timed out' }), 90000);
  const A = app.audio;
  A.init();
  A.resume();
  A.setVolumes({ master: 0.9, sfx: 0.6, music: 0.85 });
  document.body.style.cursor = 'none';
  let recorder = null, data = null;
  // output level every half second (rms / peak), to check the mix without listening
  const meter = A.ctx.createAnalyser();
  meter.fftSize = 2048;
  const buf = new Float32Array(meter.fftSize);
  report.levels = [];
  const lv = setInterval(() => {
    meter.getFloatTimeDomainData(buf);
    let sum = 0, peak = 0;
    for (const v of buf) [sum, peak] = [sum + v * v, Math.max(peak, Math.abs(v))];
    report.levels.push(Math.sqrt(sum / buf.length).toFixed(2) + '/' + peak.toFixed(2));
  }, 500);
  try {
    await playFinale(app, ['rook', 'volt', 'brick', 'sparks'], {
      ready: async () => {
        recorder = await startRecorder(A);
        A.master.connect(meter); // after the recorder rewires the output
        await wait(200);
      },
      ended: async () => {
        await wait(300);
        data = await recorder.finish();
      },
    });
    clearInterval(lv);
    if (!data) throw new Error('the recorder produced nothing');
    report.file = await window.native.trailerSave(data, recorder.ext, 'finale');
    report.mb = +(data.byteLength / 1e6).toFixed(1);
  } catch (err) {
    report.ok = false;
    report.error = String((err && err.stack) || err);
  }
  clearTimeout(stuck);
  window.native.smokeDone(report);
}
