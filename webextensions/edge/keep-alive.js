/*
This Source Code Form is subject to the terms of the Mozilla Public
License, v. 2.0. If a copy of the MPL was not distributed with this
file, You can obtain one at https://mozilla.org/MPL/2.0/.

Copyright (c) 2026 ClearCode Inc.
*/

'use strict';

import { loadConfig } from './config-loader.js';

const ALARM_NAME = 'keep-alive';
const ALARM_PERIOD_MINUTES = 1;
// An extension API call restarts the 30 second idle timer.
const PING_INTERVAL_MS = 20000;

export const KeepAlive = {
  async init() {
    // Brings the worker back if it is unloaded all the same. The event needs no
    // handler of its own: waking the worker runs everything from the top.
    chrome.alarms.create(ALARM_NAME, { periodInMinutes: ALARM_PERIOD_MINUTES });

    // A worker without a config is left to be unloaded, so that the next start
    // asks the host again.
    if (!await loadConfig()) return;
    setInterval(() => chrome.runtime.getPlatformInfo(), PING_INTERVAL_MS);
  },
}
