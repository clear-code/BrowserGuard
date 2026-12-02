/*
This Source Code Form is subject to the terms of the Mozilla Public
License, v. 2.0. If a copy of the MPL was not distributed with this
file, You can obtain one at https://mozilla.org/MPL/2.0/.

Copyright (c) 2026 ClearCode Inc.
*/

'use strict';

import { it, mock } from 'node:test';
import assert from 'node:assert/strict';

import { i18n } from './i18n-stub.js';

// Its own file, so config-loader starts without a cached config.
mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-08-07T12:00:00') });

// An error response carries no config, which counts as a failure too.
let hostResponse = { Success: false, Error: 'broken config' };
let configRequests = 0;

globalThis.chrome = {
  i18n,
  runtime: {
    sendNativeMessage: (_server, payload) => {
      if (payload?.message?.startsWith('C ')) {
        configRequests++;
        return Promise.resolve(hostResponse);
      }
      return Promise.resolve({});
    },
    connectNative: () => ({
      onDisconnect: { addListener: () => {} },
      onMessage: { addListener: () => {} },
      postMessage: () => {},
    }),
  },
};

const { UploadGuard } = await import('../edge/upload-guard.js');
const { RETRY_INTERVAL_MS } = await import('../edge/config-loader.js');

function upload(path) {
  return UploadGuard.onBeforeRequest({
    type: 'sub_frame',
    url: 'https://example.com/upload',
    timeStamp: Date.now(),
    requestBody: { raw: [{ file: path }] },
  });
}

it('lets uploads through while the host is unreachable, and applies the rules once it answers', async () => {
  await UploadGuard.init();

  assert.deepEqual(upload('C:\\a\\setup.exe'), {});
  await UploadGuard.loading;

  // The failure is kept for a while, so the host is not spawned per request.
  assert.equal(configRequests, 1);

  hostResponse = { Success: true, Config: { UploadGuard: { BlockedExtensions: ['.exe'] } } };
  mock.timers.tick(RETRY_INTERVAL_MS);

  // The request that triggers the retry is judged before the answer arrives.
  assert.deepEqual(upload('C:\\a\\setup.exe'), {});
  await UploadGuard.loading;

  assert.equal(configRequests, 2);
  assert.deepEqual(upload('C:\\a\\notes.txt'), {});
  assert.deepEqual(upload('C:\\a\\setup.exe'), { cancel: true });
});

