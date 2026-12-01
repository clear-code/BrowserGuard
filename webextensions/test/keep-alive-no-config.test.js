/*
This Source Code Form is subject to the terms of the Mozilla Public
License, v. 2.0. If a copy of the MPL was not distributed with this
file, You can obtain one at https://mozilla.org/MPL/2.0/.

Copyright (c) 2026 ClearCode Inc.
*/

'use strict';

import { it, mock } from 'node:test';
import assert from 'node:assert/strict';

mock.timers.enable({ apis: ['setInterval'] });

function start(response) {
  const calls = { alarms: [], pings: 0 };
  globalThis.chrome = {
    alarms: { create: (name, info) => calls.alarms.push({ name, ...info }) },
    runtime: {
      sendNativeMessage: () => Promise.resolve(response),
      getPlatformInfo: () => { calls.pings++; },
    },
  };
  return calls;
}

it('lets a worker without a config be unloaded, with an alarm to revive it', async () => {
  const calls = start(null);
  const { KeepAlive } = await import('../edge/keep-alive.js');

  await KeepAlive.init();
  mock.timers.tick(60000);

  assert.equal(calls.pings, 0);
  assert.deepEqual(calls.alarms, [{ name: 'keep-alive', periodInMinutes: 1 }]);
});
