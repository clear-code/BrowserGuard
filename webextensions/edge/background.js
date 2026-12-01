/*
This Source Code Form is subject to the terms of the Mozilla Public
License, v. 2.0. If a copy of the MPL was not distributed with this
file, You can obtain one at https://mozilla.org/MPL/2.0/.

Copyright (c) 2026 ClearCode Inc.
*/

'use strict';

import { UploadGuard } from './upload-guard.js';
import { StartupLauncher } from './startup-launcher.js';
import { UploadPipeline } from './upload-pipeline.js';
import { NetLogger } from './net-logger.js';
import { SettingPageFilter } from './setting-page-filter.js';
import { UsageTimeLimit } from './usage-time-limit.js';
import { TabCountLimit } from './tab-count-limit.js';
import { KeepAlive } from './keep-alive.js';

// The URL prefixes come from the config, so register without a filter and
// decide inside the handler instead.
SettingPageFilter.init();
chrome.webNavigation.onCommitted.addListener(
  SettingPageFilter.onCommitted.bind(SettingPageFilter)
);

UploadGuard.init();
KeepAlive.init();

chrome.webRequest.onBeforeRequest.addListener(
  UploadPipeline.onBeforeRequest.bind(UploadPipeline),
  { urls: ["<all_urls>"] },
  ["blocking", "requestBody"]
);

chrome.runtime.onStartup.addListener(() => {
  StartupLauncher.onStartup.bind(StartupLauncher)();
  UsageTimeLimit.onStartup();
});

// The service worker can still be unloaded, so the limits are re-evaluated
// from stored state on an alarm rather than from a timer held in memory.
UsageTimeLimit.init();

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === UsageTimeLimit.ALARM_NAME) UsageTimeLimit.check();
  if (alarm.name === UsageTimeLimit.DEADLINE_ALARM_NAME) UsageTimeLimit.onDeadlineReached();
});

TabCountLimit.init();

// Closing a tab can never put the count over the limit, so only the tabs that
// are opened are worth waking the worker for.
chrome.tabs.onCreated.addListener(() => TabCountLimit.check());

NetLogger.init();

chrome.webNavigation.onCompleted.addListener(
  NetLogger.onNavigationCompleted.bind(NetLogger)
);

// Registered on its own, unlike the file bridge above: this one is meant to
// see an upload that upload-guard refused, and record the attempt. The bridge
// is not, because it would leave a copy of a file that never left the machine.
chrome.webRequest.onBeforeRequest.addListener(
  NetLogger.onBeforeRequest.bind(NetLogger),
  { urls: ['<all_urls>'] },
  ['requestBody']
);

chrome.downloads.onChanged.addListener(
  NetLogger.onDownloadChanged.bind(NetLogger)
);

chrome.runtime.onMessage.addListener((msg, _sender) => {
  if (msg.type === 'print') {
    NetLogger.onPrint(msg);
  }
});
