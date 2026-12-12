import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';

// Each test loads a fresh module copy so the 1100 ms rate-limit state does not
// leak between tests. No request ever leaves the process: fetch is stubbed.
let caseId = 0;
function freshGeocode() {
  caseId += 1;
  return import(`../src/geocode.js?case=${caseId}`);
}

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

const FEATURES = [
  {
    place_id: 101,
    lat: '35.6892',
    lon: '51.389',
    name: 'تهران',
    display_name: 'تهران، شهرستان تهران، 11369، ایران',
    class: 'place',
    type: 'city',
  },
  {
    place_id: 102,
    lat: '35.7',
    lon: '51.4',
    display_name: 'خیابان ولیعصر، تهران، ایران',
    class: 'highway',
    type: 'road',
  },
];

function okResponse(payload) {
  return {
    ok: true,
    status: 200,
    json: async () => payload,
  };
}

function rateLimitedResponse() {
  return {
    ok: false,
    status: 429,
    json: async () => ({}),
  };
}

/** Photon returns GeoJSON; `type` is used for the kind mapping. */
function photonResponse(types) {
  return {
    features: types.map((type, index) => ({
      geometry: { coordinates: [51.389 + index * 0.01, 35.6892] },
      properties: {
        name: `مکان-${index}`,
        type,
        osm_type: 'node',
        osm_id: index + 1,
      },
    })),
  };
}

test('searchPlaces: short queries reject EMPTY without any request', async () => {
  const { searchPlaces, GeocodeError } = await freshGeocode();
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    throw new Error('network should not be used');
  };

  for (const query of ['', 'a', '  ب ', null, undefined]) {
    await assert.rejects(searchPlaces(query), (err) => {
      assert.ok(err instanceof GeocodeError);
      assert.equal(err.code, 'EMPTY');
      return true;
    });
  }
  assert.equal(calls, 0);
});

test('searchPlaces: maps Nominatim features to name/detail/kind/coords', async () => {
  const { searchPlaces } = await freshGeocode();
  let requestedUrl = '';
  globalThis.fetch = async (url) => {
    requestedUrl = String(url);
    return okResponse(FEATURES);
  };

  const results = await searchPlaces('تهران', { limit: 2 });

  assert.match(requestedUrl, /nominatim\.openstreetmap\.org\/search\?/);
  assert.match(requestedUrl, /format=jsonv2/);
  assert.match(requestedUrl, /limit=2/);
  assert.match(requestedUrl, /accept-language=fa/);
  assert.match(requestedUrl, /q=/);

  assert.equal(results.length, 2);

  assert.deepEqual(results[0], {
    id: '101',
    name: 'تهران',
    detail: 'شهرستان تهران، ایران',
    lat: 35.6892,
    lon: 51.389,
    kind: 'city',
  });

  assert.deepEqual(results[1], {
    id: '102',
    name: 'خیابان ولیعصر',
    detail: 'تهران، ایران',
    lat: 35.7,
    lon: 51.4,
    kind: 'road',
  });
});

test('searchPlaces: HTTP 429 on all providers becomes RATE_LIMITED', async () => {
  const { searchPlaces, GeocodeError } = await freshGeocode();
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return rateLimitedResponse();
  };

  await assert.rejects(searchPlaces('تهران'), (err) => {
    assert.ok(err instanceof GeocodeError);
    assert.equal(err.code, 'RATE_LIMITED');
    return true;
  });
  assert.equal(calls, 2, 'a 429 must not stop the fallback provider');
});

test('searchPlaces: an empty primary result falls back to the next provider', async () => {
  const { searchPlaces } = await freshGeocode();
  const urls = [];
  globalThis.fetch = async (url) => {
    const target = String(url);
    urls.push(target);
    if (target.includes('nominatim')) return okResponse([]);
    return okResponse(photonResponse(['town', 'suburb', 'neighbourhood']));
  };

  const results = await searchPlaces('تهران');

  assert.equal(urls.length, 2);
  assert.match(urls[0], /nominatim/);
  assert.match(urls[1], /photon/);
  assert.equal(results.length, 3);
  assert.deepEqual(results.map((item) => item.kind), ['city', 'city', 'city']);
});

test('searchPlaces: HTTP 429 on the primary falls back to the next provider', async () => {
  const { searchPlaces } = await freshGeocode();
  const urls = [];
  globalThis.fetch = async (url) => {
    const target = String(url);
    urls.push(target);
    if (target.includes('nominatim')) return rateLimitedResponse();
    return okResponse(photonResponse(['city']));
  };

  const results = await searchPlaces('تهران');

  assert.equal(urls.length, 2);
  assert.match(urls[0], /nominatim/);
  assert.match(urls[1], /photon/);
  assert.equal(results.length, 1);
  assert.equal(results[0].name, 'مکان-0');
});

test('searchPlaces: a fetch failure becomes NETWORK', async () => {
  const { searchPlaces, GeocodeError } = await freshGeocode();
  globalThis.fetch = async () => {
    throw new TypeError('offline');
  };

  await assert.rejects(searchPlaces('تهران'), (err) => {
    assert.ok(err instanceof GeocodeError);
    assert.equal(err.code, 'NETWORK');
    return true;
  });
});

test('searchPlaces: empty answers from all providers become NO_RESULTS', async () => {
  const { searchPlaces, GeocodeError } = await freshGeocode();
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return okResponse([]);
  };

  await assert.rejects(searchPlaces('جایی که نیست'), (err) => {
    assert.ok(err instanceof GeocodeError);
    assert.equal(err.code, 'NO_RESULTS');
    return true;
  });
  assert.equal(calls, 2, 'a valid empty answer must not stop the fallback provider');
});

test('searchPlaces: an empty answer wins over 429 when providers disagree', async () => {
  const { searchPlaces, GeocodeError } = await freshGeocode();
  globalThis.fetch = async (url) =>
    String(url).includes('nominatim') ? okResponse([]) : rateLimitedResponse();

  await assert.rejects(searchPlaces('جایی که نیست'), (err) => {
    assert.ok(err instanceof GeocodeError);
    assert.equal(err.code, 'NO_RESULTS');
    return true;
  });
});

test('searchPlaces: an already aborted signal becomes ABORTED without a request', async () => {
  const { searchPlaces, GeocodeError } = await freshGeocode();
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return okResponse(FEATURES);
  };

  const controller = new AbortController();
  controller.abort();

  await assert.rejects(searchPlaces('تهران', { signal: controller.signal }), (err) => {
    assert.ok(err instanceof GeocodeError);
    assert.equal(err.code, 'ABORTED');
    return true;
  });
  assert.equal(calls, 0);
});

test('searchPlaces: aborting in flight becomes ABORTED', async () => {
  const { searchPlaces, GeocodeError } = await freshGeocode();
  globalThis.fetch = async (_url, options) =>
    new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => {
        const err = new Error('aborted');
        err.name = 'AbortError';
        reject(err);
      });
    });

  const controller = new AbortController();
  const pending = searchPlaces('تهران', { signal: controller.signal });
  controller.abort();

  await assert.rejects(pending, (err) => {
    assert.ok(err instanceof GeocodeError);
    assert.equal(err.code, 'ABORTED');
    return true;
  });
});

test('searchPlaces: a second call inside 1100 ms throws RATE_LIMITED', async () => {
  const { searchPlaces, GeocodeError } = await freshGeocode();
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return okResponse(FEATURES.slice(0, 1));
  };

  const first = await searchPlaces('تهران');
  assert.equal(first.length, 1);

  await assert.rejects(searchPlaces('مشهد'), (err) => {
    assert.ok(err instanceof GeocodeError);
    assert.equal(err.code, 'RATE_LIMITED');
    return true;
  });
  assert.equal(calls, 1, 'the superseded call must not reach the network');
});

test('searchPlaces: a response arriving after the timeout is ignored', async (t) => {
  const { searchPlaces } = await freshGeocode();
  t.mock.timers.enable({ apis: ['setTimeout'] });

  const urls = [];
  let lateJsonCalls = 0;
  globalThis.fetch = async (url) => {
    const target = String(url);
    urls.push(target);
    if (target.includes('nominatim')) {
      return {
        ok: true,
        status: 200,
        json: async () => {
          lateJsonCalls += 1;
          return FEATURES;
        },
      };
    }
    return okResponse(photonResponse(['city']));
  };

  const pending = searchPlaces('تهران');
  t.mock.timers.tick(4500); // fire the internal ATTEMPT_TIMEOUT_MS timer
  const results = await pending;

  assert.equal(lateJsonCalls, 0, 'a late body must never be parsed');
  assert.equal(urls.length, 2);
  assert.match(urls[1], /photon/, 'the timed-out provider must not win');
  assert.equal(results.length, 1);
  assert.equal(results[0].name, 'مکان-0');
});

test('searchPlaces: a missing fetch does not consume the rate-limit window', async () => {
  const { searchPlaces, GeocodeError } = await freshGeocode();
  globalThis.fetch = undefined;

  await assert.rejects(searchPlaces('تهران'), (err) => {
    assert.ok(err instanceof GeocodeError);
    assert.equal(err.code, 'NETWORK');
    return true;
  });

  globalThis.fetch = async () => okResponse(FEATURES.slice(0, 1));
  const results = await searchPlaces('تهران');
  assert.equal(results.length, 1, 'the next call must still be allowed through');
});
