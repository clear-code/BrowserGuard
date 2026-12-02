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
let managedPolicy = {};
const warnings = [];

globalThis.chrome = {
  i18n,
  runtime: {
    sendNativeMessage: (_server, payload) => {
      if (payload?.message?.startsWith('C ')) {
        configRequests++;
        return Promise.resolve(hostResponse);
      }
      if (payload?.message?.startsWith('W ')) {
        warnings.push(payload.message.slice(2));
      }
      return Promise.resolve({});
    },
    connectNative: () => ({
      onDisconnect: { addListener: () => {} },
      onMessage: { addListener: () => {} },
      postMessage: () => {},
    }),
  },
  storage: {
    managed: {
      get: key => Promise.resolve(key in managedPolicy ? { [key]: managedPolicy[key] } : {}),
    },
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

async function retry() {
  mock.timers.tick(RETRY_INTERVAL_MS);
  upload('C:\\a\\trigger.txt');
  await UploadGuard.loading;
}

// The steps share the singletons, so they run in order and build on each other.

it('refuses uploads while the host is unreachable when the policy says Block', async () => {
  managedPolicy = { UploadGuardOnConfigLoadFailure: 'Block' };
  await UploadGuard.init();

  assert.deepEqual(upload('C:\\a\\notes.txt'), { cancel: true });
  assert.ok(warnings.at(-1).includes('管理者に連絡'));
});

it('keeps the failure for a while, so the host is not spawned per request', async () => {
  upload('C:\\a\\notes.txt');
  await UploadGuard.loading;

  assert.equal(configRequests, 1);
});

it('lets uploads through while the host is unreachable by default', async () => {
  managedPolicy = {};
  await retry();

  assert.equal(configRequests, 2);
  assert.deepEqual(upload('C:\\a\\setup.exe'), {});
});

it('ignores the case of the policy value', async () => {
  managedPolicy = { UploadGuardOnConfigLoadFailure: ' block ' };
  await retry();

  assert.deepEqual(upload('C:\\a\\notes.txt'), { cancel: true });
});

it('applies the rules once the host answers, whatever the policy says', async () => {
  hostResponse = { Success: true, Config: { UploadGuard: { BlockedExtensions: ['.exe'] } } };
  await retry();

  assert.deepEqual(upload('C:\\a\\notes.txt'), {});
  assert.deepEqual(upload('C:\\a\\setup.exe'), { cancel: true });
});
