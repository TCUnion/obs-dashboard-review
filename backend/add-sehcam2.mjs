import { OBSWebSocket } from 'obs-websocket-js';

const obs = new OBSWebSocket();
await obs.connect('ws://127.0.0.1:4455', '7H0Yj2tZFEQY3P1w');

const SCENE = 'SEH cam 2';
const SCALE = 0.375;
// grid geometry (matches old "SEH cam"): 4 cols x rows, tile step 480x270
const cams = {
  'cam01 FLV': { url: 'https://srs.seh.com.tw/live/cam01-REDACTED.flv', x: 0,    y: 0   },
  'cam02 FLV': { url: 'https://srs.seh.com.tw/live/cam02-REDACTED.flv', x: 480,  y: 0   },
  'cam03 FLV': { url: 'https://srs.seh.com.tw/live/cam03-REDACTED.flv', x: 960,  y: 0   },
  'cam04 FLV': { url: 'https://srs.seh.com.tw/live/cam04-REDACTED.flv', x: 1440, y: 0   },
  'cam05 FLV': { url: 'https://srs.seh.com.tw/live/cam05-REDACTED.flv', x: 0,    y: 270 },
  'cam06 FLV': { url: 'https://srs.seh.com.tw/live/cam06-REDACTED.flv', x: 480,  y: 270 },
  'cam07 FLV': { url: 'https://srs.seh.com.tw/live/cam07-REDACTED.flv', x: 960,  y: 270 },
  'cam08 FLV': { url: 'https://srs.seh.com.tw/live/cam08-REDACTED.flv', x: 1440, y: 270 },
  'cam09 FLV': { url: 'https://srs.seh.com.tw/live/cam09-REDACTED.flv', x: 0,    y: 540 },
  'cam10 FLV': { url: 'https://srs.seh.com.tw/live/cam10-REDACTED.flv', x: 480,  y: 540 },
};

// verify we're on tcu collection via known scene names
const { scenes } = await obs.call('GetSceneList');
const names = scenes.map((s) => s.sceneName);
if (!names.includes('SEH cam') || !names.includes('比賽中')) {
  console.error('does not look like tcu collection (missing known scenes) — abort. scenes:', names);
  await obs.disconnect();
  process.exit(1);
}
if (names.includes(SCENE)) {
  console.error(`scene "${SCENE}" already exists — abort to avoid dupes`);
  await obs.disconnect();
  process.exit(1);
}
await obs.call('CreateScene', { sceneName: SCENE });
console.log('created scene:', SCENE);

for (const [name, c] of Object.entries(cams)) {
  const { sceneItemId } = await obs.call('CreateInput', {
    sceneName: SCENE,
    inputName: name,
    inputKind: 'ffmpeg_source',
    inputSettings: {
      input: c.url,
      input_format: '',
      is_local_file: false,
      hw_decode: true,
      close_when_inactive: false,
      restart_on_activate: false,
      clear_on_media_end: true,
      reconnect_delay_sec: 2,
      buffering_mb: 2,
    },
    sceneItemEnabled: true,
  });
  await obs.call('SetSceneItemTransform', {
    sceneName: SCENE,
    sceneItemId,
    sceneItemTransform: {
      positionX: c.x,
      positionY: c.y,
      scaleX: SCALE,
      scaleY: SCALE,
      boundsType: 'OBS_BOUNDS_NONE',
    },
  });
  console.log(`+ ${name} @(${c.x},${c.y})`);
}

await obs.disconnect();
console.log('done — added scene "%s" with %d cams into tcu', SCENE, Object.keys(cams).length);
