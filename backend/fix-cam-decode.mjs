import { OBSWebSocket } from 'obs-websocket-js';

const obs = new OBSWebSocket();
await obs.connect('ws://127.0.0.1:4455', '7H0Yj2tZFEQY3P1w');

const { inputs } = await obs.call('GetInputList');
const cams = inputs.filter((i) => i.inputKind === 'ffmpeg_source');
console.log(`found ${cams.length} ffmpeg_source inputs`);

for (const cam of cams) {
  const { inputSettings } = await obs.call('GetInputSettings', { inputName: cam.inputName });
  // only touch network streams (skip local mp4 files)
  if (inputSettings.is_local_file) {
    console.log(`skip (local file): ${cam.inputName}`);
    continue;
  }
  await obs.call('SetInputSettings', {
    inputName: cam.inputName,
    inputSettings: { hw_decode: true, close_when_inactive: false, restart_on_activate: false },
    overlay: true,
  });
  const { inputSettings: after } = await obs.call('GetInputSettings', { inputName: cam.inputName });
  console.log(`${cam.inputName}: hw_decode=${after.hw_decode} close_when_inactive=${after.close_when_inactive}`);
}

await obs.disconnect();
console.log('done');
