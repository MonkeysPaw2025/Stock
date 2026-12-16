/**
 * The harness, checked in the browser: the parts of it that only mean something there. If a
 * product flow fails in a way that makes no sense, run this one first (`npm run e2e -- harness`).
 * It also shows every helper in use.
 */
import {
  IMAGE_DATABASE,
  PHOTO_COLORS,
  assert,
  cancelFileChooser,
  captureDownload,
  check,
  chooseFiles,
  defineFlow,
  eventually,
  expectPath,
  garmentPhoto,
  localDayKey,
  personPhoto,
  seed,
  shiftDay,
} from '../lib';

/** What the app's own photo picker does on the web, reduced to a button: open a file input, report what came back. */
const PICKER_SCRIPT = `
  window.__picked = null;
  const button = document.createElement('button');
  button.textContent = 'Pick';
  button.setAttribute('data-testid', 'harness-pick');
  button.style.cssText = 'position:fixed;top:8px;left:8px;z-index:99999;min-height:44px';
  button.addEventListener('click', () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.multiple = true;
    input.addEventListener('change', () => {
      window.__picked = [...(input.files || [])].map((file) => ({ name: file.name, type: file.type, size: file.size }));
    });
    input.addEventListener('cancel', () => input.dispatchEvent(new Event('change')));
    input.dispatchEvent(new MouseEvent('click'));
  });
  document.body.appendChild(button);
`;

interface Picked {
  name: string;
  type: string;
  size: number;
}

export default defineFlow({
  name: 'harness',
  description: 'The test harness itself, in the browser',
  checks: [
    check('seeded photos are in the image store the app reads', async (t) => {
      const seeded = await seed('atLimit', { photos: 3 });
      const app = await t.open({ seed: seeded });
      await expectPath(app.page, '/');
      const stored = await app.page.evaluate(
        (database) =>
          new Promise<{ key: string; type: string; size: number }[]>((resolve, reject) => {
            const request = indexedDB.open(database.name, database.version);
            request.onerror = () => reject(new Error('could not open the image store'));
            request.onsuccess = () => {
              const store = request.result
                .transaction(database.store, 'readonly')
                .objectStore(database.store);
              const keys = store.getAllKeys();
              const values = store.getAll();
              values.onsuccess = () =>
                resolve(
                  (values.result as Blob[]).map((blob, index) => ({
                    key: String(keys.result[index]),
                    type: blob.type,
                    size: blob.size,
                  })),
                );
            };
          }),
        IMAGE_DATABASE,
      );
      assert.deepEqual(
        stored.map((entry) => entry.key).sort(),
        seeded.images.map((image) => image.key).sort(),
      );
      assert.ok(stored.every((entry) => entry.type === 'image/png' && entry.size > 500));
      const wardrobe = await app.stored('wardrobe');
      assert.equal(wardrobe?.garments.filter((garment) => garment.imageRef !== null).length, 3);
    }),

    check('the file chooser and download helpers deliver, cancel and capture', async (t) => {
      const app = await t.open({ seed: await seed('empty') });
      await app.page.evaluate(PICKER_SCRIPT);
      const pick = (): Promise<void> => app.page.getByTestId('harness-pick').click();
      const picked = (): Promise<Picked[] | null> =>
        app.page.evaluate(() => (window as unknown as { __picked: Picked[] | null }).__picked);

      const photos = [
        await garmentPhoto({ color: PHOTO_COLORS.olive }),
        await personPhoto({ backdrop: 'busy' }),
      ];
      await chooseFiles(app.page, pick, photos);
      const delivered = await eventually(
        picked,
        (files) => files !== null,
        () => 'the page never saw the chosen files',
      );
      assert.deepEqual(
        delivered,
        photos.map((photo) => ({ name: photo.name, type: photo.mimeType, size: photo.buffer.length })),
      );

      await app.page.evaluate(() => {
        (window as unknown as { __picked: null }).__picked = null;
      });
      await cancelFileChooser(app.page, pick);
      assert.deepEqual(
        await eventually(
          picked,
          (files) => files !== null,
          () => 'the page never saw the cancel',
        ),
        [],
      );

      await t.step('a file the page saves is captured', async () => {
        const saved = await captureDownload(app.page, () =>
          app.page.evaluate(() => {
            const link = document.createElement('a');
            link.href = URL.createObjectURL(new Blob(['{"app":"stock"}'], { type: 'application/json' }));
            link.download = 'stock-backup.json';
            document.body.appendChild(link);
            link.click();
          }),
        );
        assert.deepEqual(saved, { name: 'stock-backup.json', text: '{"app":"stock"}' });
      });
    }),

    check('a photo the browser has re-encoded is still read and cut out by the server', async (t) => {
      const app = await t.open({ seed: await seed('pro') });
      const photo = await garmentPhoto({ shape: 'trousers', color: PHOTO_COLORS.camel });
      // What the app does before an upload: decode, draw, and encode again as a JPEG.
      const answers = await app.page.evaluate(
        async ({ url, base64 }) => {
          const image = new Image();
          image.src = `data:image/jpeg;base64,${base64}`;
          await image.decode();
          const canvas = document.createElement('canvas');
          canvas.width = image.naturalWidth;
          canvas.height = image.naturalHeight;
          canvas.getContext('2d')?.drawImage(image, 0, 0);
          const encoded = canvas.toDataURL('image/jpeg', 0.82).split(',')[1] ?? '';
          const post = (path: string): Promise<unknown> =>
            fetch(`${url}${path}`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ image: { base64: encoded, mediaType: 'image/jpeg' } }),
            }).then((response) => response.json());
          const analysis = (await post('/v1/garments/analyze')) as {
            garments: { attributes: { name: string } }[];
          };
          const cutout = (await post('/v1/images/cutout')) as {
            applied: boolean;
            image: { mediaType: string };
          };
          return {
            names: analysis.garments.map((garment) => garment.attributes.name),
            applied: cutout.applied,
            mediaType: cutout.image.mediaType,
          };
        },
        { url: t.stub.url, base64: photo.buffer.toString('base64') },
      );
      assert.deepEqual(answers, { names: ['Camel trousers'], applied: true, mediaType: 'image/png' });
      assert.deepEqual(
        t.stub.calls.filter((call) => call.route !== 'health').map((call) => [call.route, call.status]),
        [
          ['analyzeGarments', 200],
          ['cutout', 200],
        ],
      );
    }),

    check('a chat reply streams into the browser piece by piece', async (t) => {
      const app = await t.open({ seed: await seed('pro') });
      t.stub.setChatDeltaDelay(40);
      const result = await app.page.evaluate(
        async ({ url, today }) => {
          const response = await fetch(`${url}/v1/stylist/chat`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              messages: [{ role: 'user', text: 'Is linen hard to iron?' }],
              garments: [],
              profile: null,
              weather: null,
              date: today,
              stream: true,
            }),
          });
          const reader = response.body?.getReader();
          if (!reader) return { status: response.status, arrivals: [] as number[], text: '' };
          const decoder = new TextDecoder();
          const arrivals: number[] = [];
          let text = '';
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            arrivals.push(performance.now());
            text += decoder.decode(value, { stream: true });
          }
          return { status: response.status, arrivals, text };
        },
        { url: t.stub.url, today: localDayKey() },
      );
      assert.equal(result.status, 200);
      const deltas = result.text.split('\n\n').filter((frame) => frame.startsWith('event: delta')).length;
      assert.ok(deltas >= 5, `expected at least five pieces, got ${deltas}`);
      assert.ok(result.text.includes('event: done'), 'the stream ends with a done event');
      const spread = (result.arrivals[result.arrivals.length - 1] ?? 0) - (result.arrivals[0] ?? 0);
      assert.ok(
        result.arrivals.length >= 4 && spread >= 100,
        `the pieces should arrive over time, not at once: ${result.arrivals.length} chunks over ${Math.round(spread)} ms`,
      );
    }),

    check('weather fixtures answer in the browser, and failure fails', async (t) => {
      const app = await t.open({ seed: await seed('sample'), weather: 'snow' });
      const forecast = await eventually(
        () => app.weather.requests.find((request) => request.kind === 'forecast'),
        (request) => request !== undefined,
        () => 'expected the app to ask for a forecast',
      );
      assert.equal(forecast?.scenario, 'snow');

      const places = await app.page.evaluate(() =>
        fetch('https://geocoding-api.open-meteo.com/v1/search?name=ber&count=8')
          .then((response) => response.json() as Promise<{ results?: { name: string }[] }>)
          .then((body) => (body.results ?? []).map((place) => place.name)),
      );
      assert.deepEqual(places, ['Berlin', 'Berlin', 'Bergen']);

      app.weather.set('failure');
      const outcome = await app.page.evaluate(
        (url) =>
          fetch(url).then(
            () => 'answered',
            () => 'failed',
          ),
        forecast?.url ?? '',
      );
      assert.equal(outcome, 'failed');
      assert.deepEqual(app.diagnostics.problems(), [], 'a chosen weather failure is not a problem');
    }),

    check('requests to outside hosts are refused and reported', async (t) => {
      const app = await t.open({ seed: await seed('empty') });
      const outcome = await app.page.evaluate(() =>
        fetch('https://example.com/collect', { method: 'POST', body: 'x' }).then(
          () => 'answered',
          () => 'refused',
        ),
      );
      assert.equal(outcome, 'refused');
      assert.deepEqual(app.diagnostics.blockedRequests, ['POST https://example.com/collect']);
      assert.equal(app.diagnostics.problems().length, 1);
      app.diagnostics.ignore('example.com');
      assert.deepEqual(app.diagnostics.problems(), []);
    }),

    check('the server can be cut off, held and let back', async (t) => {
      const app = await t.open({ seed: await seed('pro'), server: 'unreachable' });
      const health = (): Promise<string> =>
        app.page.evaluate(
          (url) =>
            fetch(`${url}/health`).then(
              (response) => String(response.status),
              () => 'unreachable',
            ),
          t.stub.url,
        );
      assert.equal(await health(), 'unreachable');
      assert.equal(t.stub.calls.length, 0, 'nothing reaches a server that is cut off');

      app.setServerReachable(true);
      assert.equal(await health(), '200');

      const hold = t.stub.stallNext('health', { thenFail: 'internal' });
      const pending = health();
      await hold.reached;
      assert.equal(t.stub.callsTo('health')[1]?.status, null, 'a held call has no answer yet');
      hold.release();
      assert.equal(await pending, '500');
      assert.deepEqual(app.diagnostics.problems(), []);
    }),

    check('a granted location reaches the forecast, and a refused one asks for nothing', async (t) => {
      const granted = await t.open({
        seed: await seed('sample', { location: 'device' }),
        geolocation: { latitude: 59.9139, longitude: 10.7522 },
      });
      const forecast = await eventually(
        () => granted.weather.requests.find((request) => request.kind === 'forecast'),
        (request) => request !== undefined,
        () => 'expected the app to ask for a forecast for the device position',
      );
      // The app rounds the position to about a kilometre before it leaves the device.
      assert.match(forecast?.url ?? '', /latitude=59\.91&longitude=10\.75&/);

      const refused = await t.open({ seed: await seed('sample', { location: 'device' }) });
      await refused.settle();
      assert.equal(refused.weather.requests.length, 0);
    }),

    check('the clock can be fixed', async (t) => {
      const day = '2031-03-09';
      const app = await t.open({
        seed: await seed('sample', { today: day }),
        now: `${day}T10:30:00`,
        weather: 'hot',
      });
      assert.equal(await app.page.evaluate(() => new Date().getFullYear()), 2031);
      const forecast = await eventually(
        () => app.weather.requests.find((request) => request.kind === 'forecast'),
        (request) => request !== undefined,
        () => 'expected the app to ask for a forecast',
      );
      const days = await app.page.evaluate(
        (url) =>
          fetch(url)
            .then((response) => response.json() as Promise<{ daily: { time: string[] } }>)
            .then((body) => body.daily.time),
        forecast?.url ?? '',
      );
      assert.equal(days[0], day);
      assert.equal(days[6], shiftDay(day, 6));
      assert.equal((await app.stored('wardrobe'))?.plans[0]?.date, shiftDay(day, 1));
    }),
  ],
});
