// Telescope-style fuzzy finder (Ctrl+Shift+F), recent routes (Alt+P,
// sessionStorage, max 25, cleared on tab close), and '?' shortcut help.
// Route index is strictly filtered server-side in src/layout/header.c.
(function () {
    'use strict';

    var MAX_RECENT = 25;
    var PREVIEW_CACHE_MAX = 12;
    var PREVIEW_DEBOUNCE_MS = 120;

    var data = null;
    var routes = [];
    var routeMap = new Map();
    var previewCache = new Map();
    var previewAbort = null;
    var previewTimer = null;

    var overlay = null;
    var mode = null; // 'find' | 'recent' | 'help' | null
    var activeIdx = 0;
    var filtered = [];
    var prevFocus = null;

    var elDialog, elTitle, elSearchWrap, elSearch, elList, elPreviewMeta,
        elPreviewBody, elOpenBtn, elHint, elHelpPane, elSplitPane;

    function isSafePath(path) {
        return typeof path === 'string'
            && path.length > 0
            && path.charAt(0) === '/'
            && path.charAt(1) !== '/'
            && path.charAt(1) !== '\\';
    }

    function readData() {
        var el = document.getElementById('telescope-data');
        if (!el) return false;
        try {
            data = JSON.parse(el.textContent);
        } catch (e) {
            data = null;
            return false;
        }
        routes = [];
        routeMap.clear();
        var list = (data && Array.isArray(data.routes)) ? data.routes : [];
        for (var i = 0; i < list.length; ++i) {
            var r = list[i];
            if (!r || !isSafePath(r.path)) continue;
            var entry = {
                path: r.path,
                title: String(r.title || r.path),
                group: String(r.group || ''),
                perm: String(r.perm || ''),
            };
            if (!routeMap.has(entry.path)) {
                routeMap.set(entry.path, entry);
                routes.push(entry);
            }
        }
        return true;
    }

    function historyKey() {
        var uid = (data && data.user) ? String(data.user) : 'guest';
        return 'webc-recent-routes:v1:' + uid;
    }

    function readRecent() {
        var out = [];
        try {
            var raw = sessionStorage.getItem(historyKey());
            if (!raw) return out;
            var parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) return out;
            var seen = new Set();
            for (var i = 0; i < parsed.length && out.length < MAX_RECENT; ++i) {
                var p = parsed[i] && parsed[i].path;
                if (!p || seen.has(p)) continue;
                var allowed = routeMap.get(p);
                if (!allowed) continue; // drop revoked/unknown routes
                seen.add(p);
                out.push({
                    path: allowed.path,
                    title: allowed.title,
                    group: allowed.group,
                    perm: allowed.perm,
                    at: parsed[i].at || 0,
                });
            }
        } catch (e) {}
        return out;
    }

    function recordCurrentVisit() {
        if (!data) return;
        var path = (data.current && isSafePath(data.current))
            ? data.current
            : location.pathname;
        var allowed = routeMap.get(path);
        if (!allowed) return;
        var items = readRecent().filter(function (x) { return x.path !== allowed.path; });
        items.unshift({ path: allowed.path, at: Date.now() });
        if (items.length > MAX_RECENT) items.length = MAX_RECENT;
        try {
            sessionStorage.setItem(historyKey(), JSON.stringify(items));
        } catch (e) {}
    }

    function scoreItem(query, item) {
        var q = String(query || '').trim();
        if (!q) return 1;
        var hay = item.title + ' ' + item.path + ' ' + item.group;
        if (window.mdFuzzy && typeof window.mdFuzzy.score === 'function') {
            return window.mdFuzzy.score(q, hay);
        }
        return hay.toLowerCase().indexOf(q.toLowerCase()) >= 0 ? 1 : -1;
    }

    function escHtml(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function isTypingTarget(el) {
        if (!el || !el.tagName) return false;
        var tag = el.tagName.toUpperCase();
        return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
            || el.isContentEditable;
    }

    function otherModalOpen() {
        return !!(document.querySelector('[data-iu-modal]:not(.hidden)')
            || document.querySelector('[data-md-create-card][open]'));
    }

    function cachePreviewGet(path) {
        if (!previewCache.has(path)) return null;
        var val = previewCache.get(path);
        previewCache.delete(path);
        previewCache.set(path, val);
        return val;
    }

    function cachePreviewSet(path, val) {
        if (previewCache.has(path)) {
            previewCache.delete(path);
        } else if (previewCache.size >= PREVIEW_CACHE_MAX) {
            previewCache.delete(previewCache.keys().next().value);
        }
        previewCache.set(path, val);
    }

    function buildSrcdoc(bodyHtml) {
        var dark = document.documentElement.classList.contains('dark');
        var lang = document.documentElement.getAttribute('lang') || 'km';
        var origin = location.origin;
        var head = '';
        var nodes = document.querySelectorAll('link[rel="stylesheet"], style');
        for (var i = 0; i < nodes.length; ++i) {
            head += nodes[i].outerHTML;
        }
        return '<!DOCTYPE html>'
            + '<html lang="' + escHtml(lang) + '"' + (dark ? ' class="dark"' : '') + '>'
            + '<head><meta charset="utf-8">'
            + '<base href="' + escHtml(origin) + '/">'
            + head
            + '<style>html,body{margin:0;padding:8px;overflow:auto;pointer-events:none;}</style>'
            + '</head>'
            + '<body class="bg-base text-text">'
            + bodyHtml
            + '</body></html>';
    }

    function renderPreviewContent(entry) {
        elPreviewBody.textContent = '';
        if (entry.kind === 'html') {
            var iframe = document.createElement('iframe');
            iframe.className = 'tel-preview-frame';
            iframe.setAttribute('sandbox', 'allow-same-origin');
            iframe.setAttribute('title', 'Preview');
            iframe.srcdoc = buildSrcdoc(entry.html);
            elPreviewBody.appendChild(iframe);
        } else if (entry.kind === 'json') {
            var pre = document.createElement('pre');
            pre.className = 'tel-preview-pre';
            pre.textContent = entry.text;
            elPreviewBody.appendChild(pre);
        } else {
            var msg = document.createElement('div');
            msg.className = 'tel-preview-msg';
            msg.textContent = entry.text;
            elPreviewBody.appendChild(msg);
        }
    }

    function loadPreview(item) {
        if (previewTimer) {
            clearTimeout(previewTimer);
            previewTimer = null;
        }
        if (previewAbort) {
            previewAbort.abort();
            previewAbort = null;
        }
        if (!item) {
            elPreviewMeta.textContent = '';
            elPreviewBody.textContent = '';
            elOpenBtn.setAttribute('disabled', 'disabled');
            return;
        }

        elOpenBtn.removeAttribute('disabled');
        elPreviewMeta.textContent = '';
        var metaTitle = document.createElement('strong');
        metaTitle.textContent = item.title;
        var metaPath = document.createElement('span');
        metaPath.className = 'tel-meta-path';
        metaPath.textContent = item.path;
        elPreviewMeta.appendChild(metaTitle);
        if (item.group) {
            var gBadge = document.createElement('span');
            gBadge.className = 'tel-badge';
            gBadge.textContent = item.group;
            elPreviewMeta.appendChild(gBadge);
        }
        if (item.perm) {
            var pBadge = document.createElement('span');
            pBadge.className = 'tel-badge tel-badge-perm';
            pBadge.textContent = item.perm;
            elPreviewMeta.appendChild(pBadge);
        }
        elPreviewMeta.appendChild(metaPath);

        var cached = cachePreviewGet(item.path);
        if (cached) {
            renderPreviewContent(cached);
            return;
        }

        var loading = document.createElement('div');
        loading.className = 'tel-preview-msg';
        loading.textContent = 'Loading preview...';
        elPreviewBody.textContent = '';
        elPreviewBody.appendChild(loading);

        previewTimer = setTimeout(function () {
            var ctrl = new AbortController();
            previewAbort = ctrl;
            fetch(item.path, {
                credentials: 'same-origin',
                cache: 'no-store',
                signal: ctrl.signal,
            })
                .then(function (res) {
                    if (!res.ok) {
                        var errEntry = {
                            kind: 'msg',
                            text: 'Preview unavailable (HTTP ' + res.status + ')',
                        };
                        renderPreviewContent(errEntry);
                        return null;
                    }
                    var ct = (res.headers.get('content-type') || '').toLowerCase();
                    return res.text().then(function (raw) {
                        return { ct: ct, raw: raw };
                    });
                })
                .then(function (payload) {
                    if (!payload || ctrl.signal.aborted) return;
                    var entry;
                    if (payload.ct.indexOf('application/json') >= 0) {
                        var formatted = payload.raw;
                        try {
                            formatted = JSON.stringify(JSON.parse(payload.raw), null, 2);
                        } catch (e) {}
                        entry = { kind: 'json', text: formatted };
                    } else if (payload.ct.indexOf('text/html') >= 0) {
                        var doc = new DOMParser().parseFromString(payload.raw, 'text/html');
                        var node = doc.querySelector('main') || doc.body;
                        var clone = node.cloneNode(true);
                        var scripts = clone.querySelectorAll('script');
                        for (var si = 0; si < scripts.length; ++si) {
                            scripts[si].parentNode.removeChild(scripts[si]);
                        }
                        entry = { kind: 'html', html: clone.innerHTML };
                    } else {
                        entry = { kind: 'msg', text: payload.raw.slice(0, 4000) };
                    }
                    cachePreviewSet(item.path, entry);
                    renderPreviewContent(entry);
                })
                .catch(function (err) {
                    if (err && err.name === 'AbortError') return;
                    renderPreviewContent({ kind: 'msg', text: 'Preview failed to load.' });
                });
        }, PREVIEW_DEBOUNCE_MS);
    }

    function navigateActive() {
        var item = filtered[activeIdx];
        if (!item || !isSafePath(item.path)) return;
        closeOverlay();
        location.assign(item.path);
    }

    function setActive(idx) {
        if (!filtered.length) {
            activeIdx = 0;
            loadPreview(null);
            return;
        }
        if (idx < 0) idx = filtered.length - 1;
        if (idx >= filtered.length) idx = 0;
        activeIdx = idx;
        var btns = elList.querySelectorAll('.tel-item');
        for (var i = 0; i < btns.length; ++i) {
            var on = i === activeIdx;
            btns[i].classList.toggle('tel-active', on);
            btns[i].setAttribute('aria-selected', on ? 'true' : 'false');
            if (on && btns[i].scrollIntoView) {
                try { btns[i].scrollIntoView({ block: 'nearest' }); } catch (e) {}
            }
        }
        loadPreview(filtered[activeIdx]);
    }

    function renderList() {
        var source = mode === 'recent' ? readRecent() : routes;
        var q = elSearch.value || '';
        var scored = [];
        for (var i = 0; i < source.length; ++i) {
            var sc = scoreItem(q, source[i]);
            if (sc >= 0) scored.push({ item: source[i], score: sc, idx: i });
        }
        if (q.trim()) {
            scored.sort(function (a, b) {
                return b.score - a.score || a.idx - b.idx;
            });
        }
        filtered = scored.map(function (x) { return x.item; });
        elList.textContent = '';

        if (!filtered.length) {
            var empty = document.createElement('div');
            empty.className = 'tel-empty';
            empty.textContent = mode === 'recent'
                ? 'No matching recent routes.'
                : 'No matching routes.';
            elList.appendChild(empty);
            loadPreview(null);
            return;
        }

        for (var j = 0; j < filtered.length; ++j) {
            (function (idx, it) {
                var btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'tel-item';
                btn.setAttribute('role', 'option');
                btn.setAttribute('aria-selected', 'false');
                var top = document.createElement('div');
                top.className = 'tel-item-top';
                var title = document.createElement('span');
                title.className = 'tel-item-title';
                title.textContent = it.title;
                top.appendChild(title);
                if (it.group) {
                    var grp = document.createElement('span');
                    grp.className = 'tel-badge';
                    grp.textContent = it.group;
                    top.appendChild(grp);
                }
                var sub = document.createElement('div');
                sub.className = 'tel-item-path';
                sub.textContent = it.path;
                btn.appendChild(top);
                btn.appendChild(sub);
                btn.addEventListener('mouseenter', function () {
                    if (activeIdx !== idx) setActive(idx);
                });
                btn.addEventListener('click', function () {
                    setActive(idx);
                    navigateActive();
                });
                elList.appendChild(btn);
            })(j, filtered[j]);
        }
        setActive(0);
    }

    function ensureOverlay() {
        if (overlay) return;
        overlay = document.createElement('div');
        overlay.className = 'tel-backdrop hidden';
        overlay.setAttribute('data-telescope-overlay', '1');
        overlay.innerHTML =
            '<div class="tel-dialog" role="dialog" aria-modal="true" aria-labelledby="tel-title" tabindex="-1">'
            + '<div class="tel-head">'
            + '  <div class="tel-head-left">'
            + '    <span id="tel-title" class="tel-title"></span>'
            + '    <span class="tel-hint" data-tel-hint></span>'
            + '  </div>'
            + '  <div class="tel-head-actions">'
            + '    <button type="button" class="tel-btn" data-tel-switch="find">Finder (Ctrl+Shift+F)</button>'
            + '    <button type="button" class="tel-btn" data-tel-switch="recent">Recent (Alt+P)</button>'
            + '    <button type="button" class="tel-btn" data-tel-switch="help">?</button>'
            + '    <button type="button" class="tel-btn" data-tel-close aria-label="Close">Esc</button>'
            + '  </div>'
            + '</div>'
            + '<div class="tel-search-wrap" data-tel-search-wrap>'
            + '  <input type="search" data-tel-search autocomplete="off" spellcheck="false" placeholder="Type to fuzzy-search routes..." class="tel-search">'
            + '</div>'
            + '<div class="tel-body" data-tel-split>'
            + '  <div class="tel-list" role="listbox" tabindex="0" data-tel-list></div>'
            + '  <div class="tel-preview">'
            + '    <div class="tel-preview-head">'
            + '      <div class="tel-preview-meta" data-tel-preview-meta></div>'
            + '      <button type="button" class="tel-btn tel-btn-primary" data-tel-open>Open &crarr;</button>'
            + '    </div>'
            + '    <div class="tel-preview-body" data-tel-preview-body></div>'
            + '  </div>'
            + '</div>'
            + '<div class="tel-help hidden" data-tel-help>'
            + '  <p class="tel-help-intro">Hidden keyboard shortcuts and quick navigation tools for this workspace:</p>'
            + '  <div class="tel-help-grid">'
            + '    <div class="tel-help-row"><kbd>Ctrl+Shift+F</kbd><span>Open Fuzzy Finder (routes, titles, reports allowed for your role)</span></div>'
            + '    <div class="tel-help-row"><kbd>Alt+P</kbd><span>Open Recent Routes (up to 25 visited in this tab; cleared on close)</span></div>'
            + '    <div class="tel-help-row"><kbd>?</kbd><span>Toggle this help overlay (when not typing in a field)</span></div>'
            + '    <div class="tel-help-row"><kbd>&uarr;</kbd> / <kbd>&darr;</kbd><span>Move selection and load live preview</span></div>'
            + '    <div class="tel-help-row"><kbd>Enter</kbd><span>Open selected route</span></div>'
            + '    <div class="tel-help-row"><kbd>Esc</kbd><span>Close the active overlay or minimize the create dialog</span></div>'
            + '  </div>'
            + '  <div class="tel-help-note">Recent routes use <code>sessionStorage</code> and stay scoped to the current tab and signed-in user. All routes and live previews enforce server-side auth and permissions.</div>'
            + '</div>'
            + '</div>';
        document.body.appendChild(overlay);

        elDialog = overlay.querySelector('.tel-dialog');
        elTitle = overlay.querySelector('#tel-title');
        elHint = overlay.querySelector('[data-tel-hint]');
        elSearchWrap = overlay.querySelector('[data-tel-search-wrap]');
        elSearch = overlay.querySelector('[data-tel-search]');
        elList = overlay.querySelector('[data-tel-list]');
        elPreviewMeta = overlay.querySelector('[data-tel-preview-meta]');
        elPreviewBody = overlay.querySelector('[data-tel-preview-body]');
        elOpenBtn = overlay.querySelector('[data-tel-open]');
        elSplitPane = overlay.querySelector('[data-tel-split]');
        elHelpPane = overlay.querySelector('[data-tel-help]');

        overlay.addEventListener('click', function (e) {
            if (e.target === overlay) closeOverlay();
        });
        overlay.querySelector('[data-tel-close]').addEventListener('click', closeOverlay);
        elOpenBtn.addEventListener('click', navigateActive);
        elSearch.addEventListener('input', renderList);

        var switchBtns = overlay.querySelectorAll('[data-tel-switch]');
        for (var i = 0; i < switchBtns.length; ++i) {
            switchBtns[i].addEventListener('click', function () {
                openOverlay(this.getAttribute('data-tel-switch'));
            });
        }
    }

    function openOverlay(nextMode) {
        if (!routes.length && !readData()) return;
        ensureOverlay();
        if (!mode) prevFocus = document.activeElement;
        mode = nextMode || 'find';
        overlay.classList.remove('hidden');

        var isHelp = mode === 'help';
        elSearchWrap.classList.toggle('hidden', isHelp);
        elSplitPane.classList.toggle('hidden', isHelp);
        elHelpPane.classList.toggle('hidden', !isHelp);

        var switchBtns = overlay.querySelectorAll('[data-tel-switch]');
        for (var i = 0; i < switchBtns.length; ++i) {
            switchBtns[i].classList.toggle(
                'tel-btn-active',
                switchBtns[i].getAttribute('data-tel-switch') === mode
            );
        }

        if (isHelp) {
            elTitle.textContent = 'Shortcuts & Tools';
            elHint.textContent = 'Press ? or Esc to close';
            elDialog.focus();
            return;
        }
        elTitle.textContent = mode === 'recent' ? 'Recent Routes' : 'Fuzzy Finder';
        elHint.textContent = mode === 'recent'
            ? 'Last ' + MAX_RECENT + ' visited in this tab'
            : routes.length + ' accessible routes';
        elSearch.value = '';
        renderList();
        elSearch.focus();
    }

    function closeOverlay() {
        if (!overlay || !mode) return;
        mode = null;
        if (previewTimer) {
            clearTimeout(previewTimer);
            previewTimer = null;
        }
        if (previewAbort) {
            previewAbort.abort();
            previewAbort = null;
        }
        overlay.classList.add('hidden');
        if (prevFocus && typeof prevFocus.focus === 'function') {
            try { prevFocus.focus(); } catch (e) {}
        }
        prevFocus = null;
    }

    function focusableInOverlay() {
        if (!elDialog) return [];
        var all = elDialog.querySelectorAll(
            'button, input, [href], [tabindex]:not([tabindex="-1"])'
        );
        var out = [];
        for (var i = 0; i < all.length; ++i) {
            if (all[i].disabled || all[i].offsetParent === null) continue;
            out.push(all[i]);
        }
        return out;
    }

    document.addEventListener('keydown', function (e) {
        if (mode) {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                closeOverlay();
                return;
            }
            if (e.key === 'Tab') {
                var items = focusableInOverlay();
                if (!items.length) return;
                var idx = items.indexOf(document.activeElement);
                e.preventDefault();
                e.stopPropagation();
                if (e.shiftKey) {
                    items[idx <= 0 ? items.length - 1 : idx - 1].focus();
                } else {
                    items[idx === -1 || idx >= items.length - 1 ? 0 : idx + 1].focus();
                }
                return;
            }
            if (mode !== 'help') {
                if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setActive(activeIdx + 1);
                    return;
                }
                if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setActive(activeIdx - 1);
                    return;
                }
                if (e.key === 'Home' && document.activeElement !== elSearch) {
                    e.preventDefault();
                    setActive(0);
                    return;
                }
                if (e.key === 'End' && document.activeElement !== elSearch) {
                    e.preventDefault();
                    setActive(filtered.length - 1);
                    return;
                }
                if (e.key === 'Enter' && (document.activeElement === elSearch || document.activeElement === elList || document.activeElement === elDialog)) {
                    e.preventDefault();
                    navigateActive();
                    return;
                }
            } else if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) {
                e.preventDefault();
                closeOverlay();
                return;
            }
        }

        // Ctrl+Shift+F -> fuzzy finder
        if (e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey && e.code === 'KeyF') {
            e.preventDefault();
            e.stopPropagation();
            if (mode === 'find') closeOverlay();
            else openOverlay('find');
            return;
        }
        // Alt+P -> recent routes (uses e.code for macOS Option+P compatibility)
        if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyP') {
            e.preventDefault();
            e.stopPropagation();
            if (mode === 'recent') closeOverlay();
            else openOverlay('recent');
            return;
        }
        // '?' -> shortcuts help when not typing and no other modal is open
        if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey
            && !isTypingTarget(e.target) && !otherModalOpen()) {
            e.preventDefault();
            openOverlay('help');
        }
    }, true);

    document.addEventListener('click', function (e) {
        var btn = e.target && e.target.closest
            ? e.target.closest('[data-telescope-help]') : null;
        if (!btn) return;
        e.preventDefault();
        if (mode === 'help') closeOverlay();
        else openOverlay('help');
    });

    function init() {
        if (!readData()) return;
        recordCurrentVisit();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
    window.addEventListener('popstate', recordCurrentVisit);
    function refresh() {
        if (!readData()) return;
        recordCurrentVisit();
    }
    window.webcTelescope = { open: openOverlay, close: closeOverlay, refresh: refresh };
})();
