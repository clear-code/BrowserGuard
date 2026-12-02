/*
This Source Code Form is subject to the terms of the Mozilla Public
License, v. 2.0. If a copy of the MPL was not distributed with this
file, You can obtain one at https://mozilla.org/MPL/2.0/.

Copyright (c) 2026 ClearCode Inc.
*/

'use strict';

import { SERVER_NAME, BROWSER } from './constants.js';

// Fetch the config from the native host. Shared by every module and fetched
// only once, so the native host process is not spawned repeatedly.
// A failure is kept only for a while: listeners such as net-logger ask on every
// request, and each retry spawns the host.
export const RETRY_INTERVAL_MS = 30000;

let configPromise = null;
let failedAt = 0;

export function loadConfig() {
  if (failedAt && Date.now() - failedAt >= RETRY_INTERVAL_MS) {
    configPromise = null;
    failedAt = 0;
  }
  return configPromise ??= fetchConfig().then(config => {
    if (!config) failedAt = Date.now();
    return config;
  });
}

async function fetchConfig() {
  const query = 'C ' + BROWSER;
  try {
    // sendNativeMessage only accepts an object, so the command is wrapped.
    const resp = await chrome.runtime.sendNativeMessage(SERVER_NAME, { message: query });
    if (!resp?.Config) {
      console.log('Cannot fetch config', JSON.stringify(resp?.Error ?? 'empty response'));
      return null;
    }
    console.log('Fetch config', JSON.stringify(resp.Config));
    return resp.Config;
  } catch (error) {
    console.log('Cannot fetch config', JSON.stringify(error?.message));
    return null;
  }
}
