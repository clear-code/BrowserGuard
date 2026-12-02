/*
This Source Code Form is subject to the terms of the Mozilla Public
License, v. 2.0. If a copy of the MPL was not distributed with this
file, You can obtain one at https://mozilla.org/MPL/2.0/.

Copyright (c) 2026 ClearCode Inc.
*/

'use strict';

import { loadConfig } from './config-loader.js';
import { NetLogger } from './net-logger.js';
import { showDialog } from './dialog.js';
import { message } from './i18n.js';

// The reason codes getBlockReason returns, and what each one is called when it
// has to be read by a person.
const REASON_MESSAGES = {
    blockedPath: 'uploadGuardReasonBlockedPath',
    blockedExtension: 'uploadGuardReasonBlockedExtension',
    pathNotAllowed: 'uploadGuardReasonPathNotAllowed',
    extensionNotAllowed: 'uploadGuardReasonExtensionNotAllowed',
    configNotLoaded: 'uploadGuardReasonConfigNotLoaded',
    configLoadFailed: 'uploadGuardReasonConfigLoadFailed',
};
import { readArray, readBoolean } from './config-value.js';

export const UploadGuard = {
    // onBeforeRequest is blocking, so cache the config for synchronous access.
    enabled: true,
    // The request that wakes an unloaded worker is handed over before the config
    // can arrive, and a blocking listener cannot wait for it. Uploads are refused
    // until then, because the rules are still empty and would let anything past.
    // A config that cannot be fetched lets uploads through unless the
    // UploadGuardOnConfigLoadFailure policy says Block. That policy comes from
    // managed storage because the host is exactly what is missing. The fetch is
    // retried so the rules apply once the host is back.
    configLoaded: false,
    loadFailed: false,
    blockOnLoadFailure: false,
    loading: null,
    blockedExtensions: [],
    allowedExtensions: [],
    allowedPatterns: [],
    blockedPatterns: [],

    init() {
        return this.loading ??= this.load().finally(() => { this.loading = null; });
    },

    async load() {
        const config = await loadConfig();
        if (!config) {
            this.blockOnLoadFailure = await this.readBlockOnLoadFailure();
        }
        this.loadFailed = !config;
        this.applyConfig(config?.UploadGuard);
        this.configLoaded = true;
    },

    async readBlockOnLoadFailure() {
        try {
            const { UploadGuardOnConfigLoadFailure: action } =
                await chrome.storage.managed.get('UploadGuardOnConfigLoadFailure');
            return String(action ?? '').trim().toLowerCase() === 'block';
        } catch (error) {
            console.error('Cannot read the managed policy', error?.message);
            return false;
        }
    },

    judge(file) {
        if (!this.configLoaded) return 'configNotLoaded';
        if (this.loadFailed && this.blockOnLoadFailure) return 'configLoadFailed';
        return this.getBlockReason(file);
    },

    // Separated from init so that it can be exercised without the browser.
    // Members the config leaves out keep their current value.
    applyConfig(uploadGuard) {
        if (!uploadGuard) return;
        this.enabled = readBoolean(uploadGuard, 'Enabled', this.enabled);
        this.blockedExtensions =
            readArray(uploadGuard, 'BlockedExtensions', this.blockedExtensions);
        this.allowedExtensions =
            readArray(uploadGuard, 'AllowedExtensions', this.allowedExtensions);
        this.allowedPatterns = this.compilePatterns(uploadGuard.AllowedPaths);
        this.blockedPatterns = this.compilePatterns(uploadGuard.BlockedPaths);
    },

    // An unusable pattern is dropped on its own, so one bad entry does not
    // silently turn the whole list into "match everything" or "match nothing".
    compilePatterns(patterns) {
        if (!Array.isArray(patterns)) {
            return [];
        }
        return patterns.map(source => {
            try {
                // Local paths are case insensitive on Windows.
                return new RegExp(source, 'i');
            } catch (error) {
                console.error('Ignoring an invalid path pattern', source, error?.message);
                return null;
            }
        }).filter(Boolean);
    },

    hasExtension(file, extensions) {
        const lower = file.toLowerCase();
        return extensions.some(ext => lower.endsWith(ext.toLowerCase()));
    },

    // Cancelling a main frame navigation leaves an error page where the form
    // was, so that one frame is sent back where it came from instead. Anything
    // else is refused outright, so that a script uploading in the background is
    // not handed a page of markup as though its upload had succeeded.
    buildCancelResponse(isMainFrame) {
        if (!isMainFrame) {
            return { cancel: true };
        }
        const html = '<script>history.back();</script>';
        return { redirectUrl: `data:text/html;charset=utf-8,${encodeURIComponent(html)}` };
    },

    // Returns null when the file may be uploaded, otherwise why it may not.
    getBlockReason(file) {
        if (this.blockedPatterns.some(pattern => pattern.test(file))) {
            return 'blockedPath';
        }
        if (this.hasExtension(file, this.blockedExtensions)) {
            return 'blockedExtension';
        }
        if (this.allowedPatterns.length > 0 &&
            !this.allowedPatterns.some(pattern => pattern.test(file))) {
            return 'pathNotAllowed';
        }
        if (this.allowedExtensions.length > 0 &&
            !this.hasExtension(file, this.allowedExtensions)) {
            return 'extensionNotAllowed';
        }
        return null;
    },

    blockedMessage(file, reason) {
        return message('uploadGuardBlockedMessage',
            [file, message(REASON_MESSAGES[reason] ?? reason)]);
    },

    onBeforeRequest(details) {
        // Retried on traffic rather than on a timer; config-loader spaces the
        // retries out so the host is not spawned per request.
        if (this.loadFailed) {
            this.init();
        }
        if (!this.enabled) {
            return {};
        }
        if (!details.requestBody?.raw) {
            return {};
        }
        const isMainFrame = (details.type === 'main_frame');
        for (const part of details.requestBody.raw) {
            if (!part.file) {
                continue;
            }
            const reason = this.judge(part.file);
            if (reason) {
                // Not awaited: this listener is blocking and has to answer at
                // once. net-logger records nothing unless it is turned on.
                NetLogger.record(
                    'upload-guard', part.file, details.url, details.timeStamp, { reason });
                // Not awaited either: the dialog stands until it is dismissed.
                showDialog(this.blockedMessage(part.file, reason));
                return this.buildCancelResponse(isMainFrame);
            }
        }
        return {};
    }
}
