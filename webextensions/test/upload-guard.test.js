/*
This Source Code Form is subject to the terms of the Mozilla Public
License, v. 2.0. If a copy of the MPL was not distributed with this
file, You can obtain one at https://mozilla.org/MPL/2.0/.

Copyright (c) 2026 ClearCode Inc.
*/

'use strict';

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { i18n } from './i18n-stub.js';

import { UploadGuard } from '../edge/upload-guard.js';

// A blocked upload is reported through net-logger, which reaches the host over
// a port, and warned about through a dialog the same host puts up. Both are
// stubbed so the report and the warning can be observed.
const reported = [];
const warnings = [];

globalThis.chrome = {
  i18n,
  runtime: {
    sendNativeMessage: (_server, payload) => {
      if (payload?.message?.startsWith('W ')) {
        warnings.push(payload.message.slice(2));
      }
      return Promise.resolve({
        Config: {
          NetLogger: { Enabled: true, Sender: { Enabled: true, Endpoint: 'https://collector.example.com/log' } },
        },
      });
    },
    connectNative: () => ({
      onDisconnect: { addListener: () => {} },
      onMessage: { addListener: () => {} },
      postMessage: message => reported.push(JSON.parse(message.message.slice(2))),
    }),
  },
};

// The report is not awaited by the listener, so it lands a few turns later.
// Every test that blocks an upload reports it, so the one wanted is picked out
// rather than assuming it is the only one to have arrived.
async function waitForReport(match) {
  for (let i = 0; i < 50; i++) {
    const found = reported.find(match);
    if (found) return found;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  return undefined;
}

// UploadGuard is a singleton, so every test starts from a known configuration
// rather than whatever the previous one left behind.
const EMPTY = {
  Enabled: true,
  BlockedExtensions: [],
  AllowedExtensions: [],
  AllowedPaths: [],
  BlockedPaths: [],
};

function configure(overrides) {
  UploadGuard.applyConfig({ ...EMPTY, ...overrides });
}

function upload(path, type = 'sub_frame') {
  return UploadGuard.onBeforeRequest({
    type,
    url: 'https://example.com/upload',
    timeStamp: Date.parse('2026-08-07T12:34:56'),
    requestBody: { raw: [{ file: path }] },
  });
}

const DOCUMENTS = '^C:\\\\Users\\\\[^\\\\]+\\\\Documents\\\\';

beforeEach(() => {
  UploadGuard.configLoaded = true;
  configure({});
});

describe('getBlockReason', () => {
  it('allows a file when nothing is configured', () => {
    assert.equal(UploadGuard.getBlockReason('C:\\anywhere\\notes.txt'), null);
  });

  it('blocks a blocked extension', () => {
    configure({ BlockedExtensions: ['.exe', '.bat'] });

    assert.equal(UploadGuard.getBlockReason('C:\\a\\setup.exe'), 'blockedExtension');
    assert.equal(UploadGuard.getBlockReason('C:\\a\\notes.txt'), null);
  });

  it('allows only the listed extensions once AllowedExtensions is set', () => {
    configure({ AllowedExtensions: ['.pdf', '.docx'] });

    assert.equal(UploadGuard.getBlockReason('C:\\a\\report.pdf'), null);
    assert.equal(UploadGuard.getBlockReason('C:\\a\\notes.txt'), 'extensionNotAllowed');
  });

  it('allows only the listed paths once AllowedPaths is set', () => {
    configure({ AllowedPaths: [DOCUMENTS] });

    assert.equal(UploadGuard.getBlockReason('C:\\Users\\taro\\Documents\\a.txt'), null);
    assert.equal(
      UploadGuard.getBlockReason('C:\\Users\\taro\\Desktop\\a.txt'),
      'pathNotAllowed');
  });

  it('carves a folder back out of an allowed path', () => {
    configure({ AllowedPaths: [DOCUMENTS], BlockedPaths: ['\\\\Confidential\\\\'] });

    assert.equal(UploadGuard.getBlockReason('C:\\Users\\taro\\Documents\\a.txt'), null);
    assert.equal(
      UploadGuard.getBlockReason('C:\\Users\\taro\\Documents\\Confidential\\a.txt'),
      'blockedPath');
    assert.equal(
      UploadGuard.getBlockReason('C:\\Users\\taro\\Documents\\Sub\\Confidential\\a.txt'),
      'blockedPath');
  });

  // The pattern is anchored on path separators, so it must not fire on a file
  // whose name merely starts with the same word.
  it('does not treat a file name as a folder', () => {
    configure({ BlockedPaths: ['\\\\Confidential\\\\'] });

    assert.equal(UploadGuard.getBlockReason('C:\\a\\ConfidentialReport.pdf'), null);
  });

  it('matches paths and extensions regardless of case', () => {
    configure({
      AllowedPaths: [DOCUMENTS],
      AllowedExtensions: ['.pdf'],
    });

    assert.equal(UploadGuard.getBlockReason('C:\\USERS\\TARO\\DOCUMENTS\\REPORT.PDF'), null);
  });

  it('lets a blocked rule win over an allowed one', () => {
    configure({
      AllowedPaths: ['^C:\\\\'],
      AllowedExtensions: ['.exe'],
      BlockedExtensions: ['.exe'],
      BlockedPaths: ['^C:\\\\Secret\\\\'],
    });

    assert.equal(UploadGuard.getBlockReason('C:\\Work\\a.exe'), 'blockedExtension');
    assert.equal(
      UploadGuard.getBlockReason('C:\\Secret\\a.pdf'),
      'blockedPath');
  });
});

describe('applyConfig', () => {
  it('drops an unusable pattern without losing the rest of the list', () => {
    configure({ AllowedPaths: ['^C:\\\\', '[', '^D:\\\\'] });

    assert.equal(UploadGuard.allowedPatterns.length, 2);
    assert.equal(UploadGuard.getBlockReason('C:\\a\\x.txt'), null);
    assert.equal(UploadGuard.getBlockReason('D:\\a\\x.txt'), null);
    assert.notEqual(UploadGuard.getBlockReason('E:\\a\\x.txt'), null);
  });

  it('ignores a missing config rather than clearing everything', () => {
    configure({ BlockedExtensions: ['.exe'] });

    UploadGuard.applyConfig(undefined);

    assert.deepEqual(UploadGuard.blockedExtensions, ['.exe']);
  });
});

describe('onBeforeRequest', () => {
  it('does nothing while disabled', () => {
    configure({ Enabled: false, BlockedExtensions: ['.exe'] });

    assert.deepEqual(upload('C:\\a\\setup.exe'), {});
  });

  it('does nothing for a request without an upload body', () => {
    configure({ BlockedExtensions: ['.exe'] });

    assert.deepEqual(UploadGuard.onBeforeRequest({ type: 'sub_frame' }), {});
  });

  it('lets an allowed file through', () => {
    configure({ BlockedExtensions: ['.exe'] });

    assert.deepEqual(upload('C:\\a\\notes.txt'), {});
  });

  it('says why the upload was blocked', () => {
    configure({ BlockedExtensions: ['.exe'] });

    upload('C:\\a\\setup.exe');

    const warning = warnings.at(-1);
    // The dialog carries the sentence from the catalogue, not the code.
    assert.ok(warning.includes('禁止された拡張子です'));
    assert.ok(warning.includes('setup.exe'));
    assert.ok(!warning.includes('blockedExtension'));
  });

  // A script uploading in the background must not be handed a page of markup
  // as though its upload had gone through.
  it('refuses the request outright below the main frame', () => {
    configure({ BlockedExtensions: ['.exe'] });

    assert.deepEqual(upload('C:\\a\\setup.exe'), { cancel: true });
  });

  // Cancelling that one would leave an error page where the form was.
  it('sends the main frame back after blocking', () => {
    configure({ BlockedExtensions: ['.exe'] });

    const response = upload('C:\\a\\setup.exe', 'main_frame');

    const html = decodeURIComponent(response.redirectUrl.split(',').slice(1).join(','));
    assert.ok(html.includes('history.back()'));
    // The warning is a dialog now, so nothing is scripted into the page.
    assert.ok(!html.includes('alert('));
  });

  it('skips parts that are not files', () => {
    configure({ BlockedExtensions: ['.exe'] });

    const response = UploadGuard.onBeforeRequest({
      type: 'sub_frame',
      requestBody: { raw: [{ bytes: new ArrayBuffer(4) }, { file: 'C:\\a\\notes.txt' }] },
    });

    assert.deepEqual(response, {});
  });

  it('blocks as soon as one of several files is not allowed', () => {
    configure({ BlockedExtensions: ['.exe'] });

    const response = UploadGuard.onBeforeRequest({
      type: 'sub_frame',
      requestBody: { raw: [{ file: 'C:\\a\\notes.txt' }, { file: 'C:\\a\\setup.exe' }] },
    });

    assert.deepEqual(response, { cancel: true });
  });
});

describe('before the config is loaded', () => {
  it('refuses a file until init has finished', async () => {
    UploadGuard.configLoaded = false;

    const loading = UploadGuard.init();

    assert.deepEqual(upload('C:\\a\\early.pdf'), { cancel: true });
    assert.ok(upload('C:\\a\\early.pdf', 'main_frame').redirectUrl);

    await loading;
    assert.deepEqual(upload('C:\\a\\early.pdf'), {});
    const entry = await waitForReport(e => e.name === 'C:\\a\\early.pdf');
    assert.equal(entry.reason, 'configNotLoaded');
  });

  it('lets a request without a file through', () => {
    UploadGuard.configLoaded = false;

    assert.deepEqual(UploadGuard.onBeforeRequest({
      type: 'xmlhttprequest',
      requestBody: { raw: [{ bytes: new ArrayBuffer(4) }] },
    }), {});
  });

  it('says to try again', () => {
    assert.ok(UploadGuard.blockedMessage('a.pdf', 'configNotLoaded').includes('もう一度'));
  });
});

describe('the audit trail', () => {
  it('reports a blocked upload to the host', async () => {
    configure({ BlockedExtensions: ['.exe'] });

    upload('C:\\tmp\\setup.exe');

    const entry = await waitForReport(e => e.name === 'C:\\tmp\\setup.exe');
    assert.ok(entry, 'the block should have been reported');
    assert.equal(entry.operation, 'upload-guard');
    assert.equal(entry.name, 'C:\\tmp\\setup.exe');
    assert.equal(entry.url, 'https://example.com/upload');
    assert.equal(entry.reason, 'blockedExtension');
    assert.equal(entry.timestamp, '2026-08-07 12:34:56');
  });

  // The log is collected from machines whose browsers may be in any language.
  // A translated reason would make the same block read differently on each.
  it('records the reason as a code, not as the sentence shown', async () => {
    configure({ BlockedPaths: ['\\\\Secret\\\\'] });

    upload('C:\\Secret\\plan.txt');

    const entry = await waitForReport(e => e.name === 'C:\\Secret\\plan.txt');
    assert.equal(entry.reason, 'blockedPath');
    assert.ok(!/[\u3040-\u30ff\u4e00-\u9fff]/.test(JSON.stringify(entry)),
      'nothing in the entry should be translated');
  });

  // The report goes out on its own; the upload is refused straight away.
  it('answers the listener without waiting for the report', () => {
    configure({ BlockedExtensions: ['.exe'] });

    const response = upload('C:\\tmp\\setup.exe');

    assert.deepEqual(response, { cancel: true });
  });
});
