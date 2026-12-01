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

it('pings within the idle timeout once the config is loaded', async () => {
  const calls = start({ Config: {} });
  const { KeepAlive } = await import('../edge/keep-alive.js');

  await KeepAlive.init();
  mock.timers.tick(60000);

  assert.equal(calls.pings, 3);
});
