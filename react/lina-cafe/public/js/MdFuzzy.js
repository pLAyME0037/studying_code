// Fuzzy-find + cached recommendations for COL_TYPE_INPUT_SELECT, plus the
// floating create overlay (draft/minimize/scope reset) and its contextual
// right-hand helper pane.
// Vanilla JS; all listeners are delegated or re-armed on md:swapped.
(function () {
    var CACHE_PREFIX = 'md-fuzzy-cache:';
    var memCache = {};
    var menu = null;
    var menuCtx = null;
    var selectBuffer = '';
    var selectBufferTimer = null;

    // Per-scope create drafts. Drafts survive a same-scope #mc-root swap
    // and are discarded when the swapped page belongs to another master.
    var drafts = {};
    var lastScope = null;
    var pendingSubmit = {};

    function lower(s) {
        return String(s == null ? '' : s).toLowerCase();
    }

    function pad2(n) {
        n = Number(n) || 0;
        return n < 10 ? '0' + n : String(n);
    }

    // ---------------------------------------------------------- fuzzy core
    function fuzzyScore(query, text) {
        var q = lower(query).trim();
        var t = lower(text);
        if (!q) return 1;
        if (!t) return -1;
        var tokens = q.split(/\s+/);
        var total = 0;
        for (var ti = 0; ti < tokens.length; ++ti) {
            var tok = tokens[ti];
            if (!tok) continue;
            var pos = 0;
            var last = -1;
            var score = 0;
            var consec = 0;
            for (var i = 0; i < tok.length; ++i) {
                var ch = tok.charAt(i);
                var idx = t.indexOf(ch, pos);
                if (idx < 0) return -1;
                score += 1;
                if (idx === last + 1) {
                    consec += 1;
                    score += 2 + consec;
                } else {
                    consec = 0;
                }
                if (idx === 0 || /[\s\-_/.,:;()]/.test(t.charAt(idx - 1))) {
                    score += 3;
                }
                last = idx;
                pos = idx + 1;
            }
            if (t.indexOf(tok) === 0) score += 10;
            total += score;
        }
        total -= (t.length - q.length) * 0.01;
        return total;
    }

    function cacheGet(key) {
        var k = CACHE_PREFIX + key;
        if (Object.prototype.hasOwnProperty.call(memCache, k)) {
            return memCache[k];
        }
        try {
            var raw = sessionStorage.getItem(k);
            if (raw === null) return null;
            var val = JSON.parse(raw);
            memCache[k] = val;
            return val;
        } catch (e) {
            return null;
        }
    }

    function cacheSet(key, value) {
        var k = CACHE_PREFIX + key;
        memCache[k] = value;
        try { sessionStorage.setItem(k, JSON.stringify(value)); }
        catch (e) {}
    }

    function filterStrings(values, query) {
        var out = [];
        for (var i = 0; i < values.length; ++i) {
            var v = values[i];
            var label = typeof v === 'string' ? v : (v.label || v.value || '');
            var sc = fuzzyScore(query, label);
            if (sc >= 0) out.push({ value: v, label: label, score: sc });
        }
        if (lower(query).trim()) {
            out.sort(function (a, b) { return b.score - a.score; });
        }
        return out;
    }

    function ensureGeoHelper(card, sel) {
        var geo = sel.getAttribute('data-geo') || '';
        var key = '__geo_' + geo;
        var item = getHelperItem(card, key);
        if (item) return item;
        var pane = card.querySelector('[data-md-create-helper]');
        if (!pane) return null;
        item = document.createElement('div');
        item.className = 'flex-1 min-h-0 flex flex-col gap-2 min-w-0 overflow-hidden hidden';
        item.setAttribute('data-md-helper-item', '');
        item.setAttribute('data-md-helper-for', key);
        item.setAttribute('data-md-helper-kind', 'fk-list');
        item._mdTargetSelect = sel;
        var titleText = geo.charAt(0).toUpperCase() + geo.slice(1);
        item.innerHTML =
            '<div class="shrink-0 flex items-center justify-between gap-2">' 
          + '<div class="text-sm font-semibold cat:text-gray-700" data-md-geo-title></div>' 
          + '<span class="text-[10px] uppercase tracking-wide px-1 py-0.5 border cat:border-gray-300 cat:bg-gray-200 cat:text-gray-600" data-md-helper-required>Optional</span>' 
          + '</div>' 
          + '<input type="search" data-md-helper-filter placeholder="Filter..." autocomplete="off"' 
          + ' class="shrink-0 w-full px-1 py-0.5 text-sm border cat:border-gray-300 cat:bg-gray-50 cat:text-gray-700">' 
          + '<div class="flex-1 min-h-0 overflow-y-auto border cat:border-gray-300 divide-y cat:divide-gray-300"' 
          + ' role="listbox" tabindex="0" data-md-rec-list data-md-rec-kind="fk-list">' 
          + '<div class="hidden px-1 py-0.5 text-sm cat:text-gray-500" data-md-rec-empty>No matches</div>' 
          + '</div>';
        var title = item.querySelector('[data-md-geo-title]');
        title.textContent = titleText;
        var flt = item.querySelector('[data-md-helper-filter]');
        flt.setAttribute('aria-label', 'Filter ' + titleText);
        item.querySelector('[data-md-rec-list]').setAttribute('aria-label', titleText);
        flt.addEventListener('input', function () {
            var list = item.querySelector('[data-md-rec-list]');
            filterRecList(list, this.value);
            setActiveRec(list, null);
        });
        pane.appendChild(item);
        return item;
    }

    function syncTargetSelectHelper(item) {
        var sel = item._mdTargetSelect;
        var list = item.querySelector('[data-md-rec-list]');
        if (!sel || !list) return;
        var items = [];
        for (var i = 0; i < sel.options.length; ++i) {
            var opt = sel.options[i];
            items.push({
                value: (opt.textContent || '').trim() || opt.value || '',
                id: opt.value || '',
                label: (opt.textContent || '').trim() || opt.value || ''
            });
        }
        renderRecItems(list, items);
        var flt = item.querySelector('[data-md-helper-filter]');
        filterRecList(list, flt ? flt.value : '');
        var selected = [sel.value];
        if (sel.selectedIndex >= 0 && sel.options[sel.selectedIndex]) {
            selected.push((sel.options[sel.selectedIndex].textContent || '').trim());
        }
        setRecSelection(item, selected);
    }
    // ---------------------------------------------------------- popup menu
    function ensureMenu() {
        if (menu) return menu;
        menu = document.createElement('div');
        menu.id = 'md-fuzzy-menu';
        menu.className = 'md-fuzzy-menu hidden';
        menu.setAttribute('role', 'listbox');
        document.body.appendChild(menu);
        menu.addEventListener('mousedown', function (e) {
            // Keep focus on the input/select while choosing an item.
            e.preventDefault();
        });
        menu.addEventListener('click', function (e) {
            var item = e.target.closest ? e.target.closest('.md-fuzzy-item') : null;
            if (!item || !menuCtx) return;
            var idx = Number(item.dataset.mdFuzzyIndex || '-1');
            if (menuCtx.filtered && menuCtx.filtered[idx]) {
                chooseMenuValue(menuCtx.filtered[idx].value);
            }
        });
        return menu;
    }

    function positionMenu(anchor) {
        var m = ensureMenu();
        var r = anchor.getBoundingClientRect();
        m.style.left = (r.left + window.pageXOffset) + 'px';
        m.style.top = (r.bottom + window.pageYOffset) + 'px';
        m.style.minWidth = Math.max(r.width, 160) + 'px';
        m.style.width = Math.max(r.width, 160) + 'px';
    }

    function hideMenu() {
        if (menu) menu.classList.add('hidden');
        menuCtx = null;
    }

    function renderMenu() {
        if (!menuCtx) return;
        var m = ensureMenu();
        var query = menuCtx.query || '';
        var filtered = filterStrings(menuCtx.items, query);
        if (filtered.length > 80) filtered = filtered.slice(0, 80);
        menuCtx.filtered = filtered;
        if (menuCtx.active >= filtered.length) menuCtx.active = filtered.length - 1;
        if (menuCtx.active < 0 && filtered.length) menuCtx.active = 0;
        m.innerHTML = '';
        for (var i = 0; i < filtered.length; ++i) {
            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'md-fuzzy-item' + (i === menuCtx.active ? ' md-fuzzy-active' : '');
            b.dataset.mdFuzzyIndex = String(i);
            b.setAttribute('role', 'option');
            b.textContent = filtered[i].label;
            m.appendChild(b);
        }
        if (!filtered.length) {
            var empty = document.createElement('div');
            empty.className = 'md-fuzzy-item';
            empty.textContent = 'No matches';
            m.appendChild(empty);
        }
        positionMenu(menuCtx.anchor);
        m.classList.remove('hidden');
    }

    function chooseMenuValue(item) {
        if (!menuCtx) return;
        var target = menuCtx.target;
        var val = typeof item === 'string' ? item : (item.label || item.value || '');
        if (target.tagName === 'SELECT') {
            target.value = item.value;
            target.dispatchEvent(new Event('change', { bubbles: true }));
            target.dispatchEvent(new Event('input', { bubbles: true }));
        } else {
            target.value = val;
            target.dispatchEvent(new Event('input', { bubbles: true }));
            target.dispatchEvent(new Event('change', { bubbles: true }));
        }
        hideMenu();
    }

    function itemsFromDatalist(input) {
        var id = input.getAttribute('data-md-list') || input.getAttribute('list');
        if (!id) return [];
        var dl = document.getElementById(id);
        var vals = [];
        if (dl) {
            var opts = dl.querySelectorAll('option');
            for (var i = 0; i < opts.length; ++i) {
                var v = opts[i].value || opts[i].textContent || '';
                if (v) vals.push(v);
            }
        }
        if (vals.length) {
            cacheSet('dl:' + id, vals);
            return vals;
        }
        var cached = cacheGet('dl:' + id);
        return Array.isArray(cached) ? cached : [];
    }

    /* Warm cache then remove native list= so browsers never draw their
     * built-in datalist popup over our custom menu or helper pane. */
    function stripNativeDatalists() {
        warmDatalists();
        var inputs = document.querySelectorAll('input[list]');
        for (var i = 0; i < inputs.length; ++i) {
            var el = inputs[i];
            var id = el.getAttribute('list');
            if (id && !el.getAttribute('data-md-list')) {
                el.setAttribute('data-md-list', id);
            }
            el.removeAttribute('list');
            el.setAttribute('autocomplete', 'off');
            el.setAttribute('aria-autocomplete', 'list');
        }
    }

    function openInputMenu(input, query) {
        var items = itemsFromDatalist(input);
        var anchor = input;
        menuCtx = {
            target: input,
            anchor: anchor,
            items: items.map(function (v) { return { value: v, label: v }; }),
            query: query || '',
            filtered: [],
            active: -1
        };
        renderMenu();
    }

    function openSelectMenu(select, query) {
        var id = 'sel:' + (select.name || '') + ':' + (select.getAttribute('id') || '');
        var opts = select.options || [];
        var items = [];
        for (var i = 0; i < opts.length; ++i) {
            var label = (opts[i].textContent || '').trim() || opts[i].value;
            items.push({ value: opts[i].value, label: label });
        }
        if (items.length) cacheSet(id, items);
        else {
            var cached = cacheGet(id);
            if (Array.isArray(cached)) items = cached;
        }
        menuCtx = {
            target: select,
            anchor: select,
            items: items,
            query: query || '',
            filtered: [],
            active: -1
        };
        renderMenu();
    }

    function moveActive(delta) {
        if (!menuCtx || !menuCtx.filtered || !menuCtx.filtered.length) return;
        menuCtx.active += delta;
        if (menuCtx.active < 0) menuCtx.active = menuCtx.filtered.length - 1;
        if (menuCtx.active >= menuCtx.filtered.length) menuCtx.active = 0;
        renderMenu();
    }

    function warmDatalists() {
        var dls = document.querySelectorAll('datalist');
        for (var i = 0; i < dls.length; ++i) {
            var id = dls[i].id;
            if (!id) continue;
            var opts = dls[i].querySelectorAll('option');
            var vals = [];
            for (var j = 0; j < opts.length; ++j) {
                var v = opts[j].value || opts[j].textContent || '';
                if (v) vals.push(v);
            }
            if (vals.length) cacheSet('dl:' + id, vals);
        }
    }

    document.addEventListener('focusin', function (e) {
        var t = e.target;
        if (!t || !t.matches) return;
        if (t.matches('input[data-md-list], input[list]')) {
            if (t.closest('[data-md-create-fields]')) return;
            openInputMenu(t, '');
        } else if (t.matches('select[data-md-fuzzy-select]')) {
            // Open the complete list; typing narrows it fuzzily.
            openSelectMenu(t, '');
        }
    });

    document.addEventListener('input', function (e) {
        var t = e.target;
        if (!t || !t.matches) return;
        if (t.matches('input[data-md-list], input[list]')) {
            if (t.closest('[data-md-create-fields]')) {
                hideMenu();
                return;
            }
            // Only the focused input owns the popup. Helper list clicks fill
            // the left input programmatically without focusing it; opening
            // the menu there would leave an orphaned popup behind.
            if (document.activeElement === t) openInputMenu(t, t.value);
            else hideMenu();
        }
    });

    document.addEventListener('focusout', function (e) {
        var t = e.target;
        if (!t || !menuCtx) return;
        if (menuCtx.target === t) hideMenu();
    });

    document.addEventListener('mousedown', function (e) {
        if (!menuCtx) return;
        if (e.target === menu || (menu && menu.contains(e.target))) return;
        if (e.target === menuCtx.target || menuCtx.target.contains(e.target)) return;
        hideMenu();
    });

    // ----------------------------------------------------- helper utilities
    function getHelperItems(card) {
        return card.querySelectorAll('[data-md-create-helper] [data-md-helper-item]');
    }

    function getHelperItem(card, name) {
        if (!card || !name) return null;
        var items = getHelperItems(card);
        for (var i = 0; i < items.length; ++i) {
            if (items[i].getAttribute('data-md-helper-for') === name) return items[i];
        }
        return null;
    }

    function getFieldControls(form, name) {
        if (!form || !name) return [];
        var out = [];
        var els = form.querySelectorAll('[data-md-create-fields] [name]');
        for (var i = 0; i < els.length; ++i) {
            var el = els[i];
            if (el.closest('[data-md-create-helper]')) continue;
            if (el.hasAttribute('data-md-checkbox-off')) continue;
            if (el.getAttribute('name') === name) out.push(el);
        }
        return out;
    }

    function primaryControl(form, name) {
        var els = getFieldControls(form, name);
        return els.length ? els[0] : null;
    }

    function findFieldControl(form, name) {
        return primaryControl(form, name);
    }

    // --------------------------------------------------- overlay lifecycle
    function syncCardAria(card) {
        var summary = card.querySelector('[data-md-create-toggle]');
        if (summary) summary.setAttribute('aria-expanded', card.open ? 'true' : 'false');
    }

    function captureDraft(card, opts) {
        var form = card.querySelector('[data-md-create-form]');
        if (!form) return;
        var scope = form.getAttribute('data-md-scope') || '';
        var entries = [];
        var controls = form.querySelectorAll('[data-md-create-fields] [name]');
        for (var i = 0; i < controls.length; ++i) {
            var el = controls[i];
            if (el.closest('[data-md-create-helper]')) continue;
            if (el.hasAttribute('data-md-checkbox-off')) continue;
            var entry = {
                name: el.getAttribute('name'),
                tag: el.tagName,
                type: (el.getAttribute('type') || '').toLowerCase(),
            };
            if (entry.tag === 'INPUT' && entry.type === 'file') {
                entry.file = (el.files && el.files[0]) ? el.files[0] : null;
            } else if (entry.type === 'checkbox' || entry.type === 'radio') {
                entry.checked = !!el.checked;
                entry.value = el.value;
            } else {
                entry.value = el.value;
            }
            entries.push(entry);
        }
        var geoStates = [];
        var geoSelects = form.querySelectorAll('[data-md-create-fields] select[data-geo]');
        for (var gi = 0; gi < geoSelects.length; ++gi) {
            geoStates.push({
                geo: geoSelects[gi].getAttribute('data-geo') || '',
                value: geoSelects[gi].value || '',
            });
        }
        drafts[scope] = {
            entries: entries,
            geo: geoStates,
            open: !!card.open,
            active: card._mdActiveHelper || '',
        };
    }

    function applyDraft(card, draft) {
        var form = card.querySelector('[data-md-create-form]');
        if (!form || !draft || !draft.entries) return;
        var savedByName = {};
        for (var si = 0; si < draft.entries.length; ++si) {
            var se = draft.entries[si];
            if (!se || !se.name) continue;
            if (!savedByName[se.name]) savedByName[se.name] = [];
            savedByName[se.name].push(se);
        }
        var seenCount = {};
        var controls = form.querySelectorAll('[data-md-create-fields] [name]');
        var filesToRestore = [];
        for (var i = 0; i < controls.length; ++i) {
            var el = controls[i];
            if (el.closest('[data-md-create-helper]')) continue;
            if (el.hasAttribute('data-md-checkbox-off')) continue;
            var name = el.getAttribute('name') || '';
            var idx = seenCount[name] || 0;
            seenCount[name] = idx + 1;
            var bucket = savedByName[name];
            var saved = null;
            if (bucket && idx < bucket.length) saved = bucket[idx];
            if (!saved) continue;
            var type = (el.getAttribute('type') || '').toLowerCase();
            if (el.tagName === 'INPUT' && type === 'file') {
                if (saved.file) {
                    try {
                        var dt = new DataTransfer();
                        dt.items.add(saved.file);
                        el.files = dt.files;
                        filesToRestore.push(el);
                    } catch (e) {}
                }
            } else if (type === 'checkbox' || type === 'radio') {
                el.checked = !!saved.checked;
            } else {
                var val = '';
                if (saved.value !== null && saved.value !== undefined) val = saved.value;
                el.value = val;
                if (el.tagName === 'SELECT') {
                    el.dispatchEvent(new Event('change', { bubbles: true }));
                }
            }
        }
        if (draft.geo && draft.geo.length) {
            var geoMap = {};
            for (var gi = 0; gi < draft.geo.length; ++gi) {
                geoMap[draft.geo[gi].geo] = draft.geo[gi].value || '';
            }
            Promise.resolve().then(function () {
                var box = form.querySelector('[data-geo-cascade]');
                if (!box) return;
                var p = box.querySelector('[data-geo="province"]');
                var d = box.querySelector('[data-geo="district"]');
                var c = box.querySelector('[data-geo="commune"]');
                var v = box.querySelector('[data-geo="village"]');
                if (p && geoMap.province) {
                    p.value = geoMap.province;
                    p.dispatchEvent(new Event('change', { bubbles: true }));
                }
                if (d && geoMap.district) {
                    d.value = geoMap.district;
                    d.dispatchEvent(new Event('change', { bubbles: true }));
                }
                if (c && geoMap.commune) {
                    c.value = geoMap.commune;
                    c.dispatchEvent(new Event('change', { bubbles: true }));
                }
                if (v && geoMap.village) {
                    var applyVillage = function () {
                        for (var oi = 0; oi < v.options.length; ++oi) {
                            if (v.options[oi].value === geoMap.village) {
                                v.value = geoMap.village;
                                v.dispatchEvent(new Event('change', { bubbles: true }));
                                return true;
                            }
                        }
                        return false;
                    };
                    if (!applyVillage() && window.MutationObserver) {
                        var vmo = new MutationObserver(function () {
                            if (applyVillage()) vmo.disconnect();
                        });
                        vmo.observe(v, { childList: true });
                    }
                }
            });
        }
        var items = getHelperItems(card);
        for (var hi = 0; hi < items.length; ++hi) {
            var hname = items[hi].getAttribute('data-md-helper-for');
            syncHelperForField(card, items[hi], hname, 'restore');
        }
        if (filesToRestore.length) {
            setTimeout(function () {
                for (var fi = 0; fi < filesToRestore.length; ++fi) {
                    filesToRestore[fi].dispatchEvent(new Event('change', { bubbles: true }));
                }
            }, 0);
        }
    }

    function getFocusable(form) {
        if (!form) return [];
        var nodes = form.querySelectorAll(
            'input, select, textarea, button, [href], [tabindex]:not([tabindex="-1"])');
        var out = [];
        for (var i = 0; i < nodes.length; ++i) {
            var el = nodes[i];
            if (el.disabled) continue;
            if (el.tabIndex < 0) continue;
            if (el.closest('.hidden')) continue;
            if (el.type === 'hidden') continue;
            if (el.offsetParent === null) continue;
            out.push(el);
        }
        return out;
    }

    function focusDialog(card) {
        // Focus the dialog container (tabindex=-1), not the first field:
        // focusing a field would activate its helper, but the pane must
        // start neutral until the user actually picks a field.
        var form = card.querySelector('[data-md-create-form]');
        if (!form) return;
        try { form.focus(); } catch (e) {}
    }

    function focusTrigger(card) {
        var summary = card.querySelector('[data-md-create-toggle]');
        if (summary) {
            try { summary.focus(); } catch (e) {}
        }
    }

    function onCardOpenState(card, open, opts) {
        syncCardAria(card);
        if (open) {
            var active = card._mdActiveHelper || '';
            if (!active) {
                var form = card.querySelector('[data-md-create-form]');
                var scope = form ? form.getAttribute('data-md-scope') : '';
                if (drafts[scope] && drafts[scope].active) active = drafts[scope].active;
            }
            activateHelper(card, active || '');
            if (!opts || !opts.noFocus) focusDialog(card);
        }
        captureDraft(card);
    }

    function setCardOpen(card, open, opts) {
        if (card.open !== !!open) card.open = !!open;
        if (card._mdLastToggleState !== !!open) {
            card._mdLastToggleState = !!open;
            onCardOpenState(card, !!open, opts || {});
        }
    }

    function minimizeCard(card) {
        setCardOpen(card, false);
        focusTrigger(card);
    }

    /* Enhance native controls inside the create overlay so no built-in
     * OS select/date/time popup ever opens in JS mode. Underlying controls
     * remain in the DOM (and enabled) so FormData and GeoCascade stay intact. */
    function upgradeCreateControls(card) {
        var form = card.querySelector('[data-md-create-form]');
        if (!form) return;
        var controls = form.querySelectorAll('[data-md-create-fields] [name], [data-md-create-fields] select[data-geo]');
        for (var i = 0; i < controls.length; ++i) {
            var el = controls[i];
            if (el.closest('[data-md-create-helper]')) continue;
            if (el.dataset.mdUpgraded === '1') continue;
            if (el.tagName === 'INPUT') {
                var t = (el.getAttribute('type') || '').toLowerCase();
                if (t === 'date' && el.hasAttribute('data-md-date-input')) {
                    el.dataset.mdUpgraded = '1';
                    el.type = 'text';
                    el.inputMode = 'numeric';
                    el.maxLength = 10;
                    el.placeholder = 'YYYY-MM-DD';
                    el.autocomplete = 'off';
                } else if (t === 'time' && el.hasAttribute('data-md-time-input')) {
                    el.dataset.mdUpgraded = '1';
                    el.type = 'text';
                    el.maxLength = 11;
                    el.placeholder = 'HH:MM AM/PM';
                    el.autocomplete = 'off';
                    var initT = canonicalFieldTime(el.value) || parseTimeText(el.value);
                    if (initT) el.value = formatTime12(initT);
                } else if (t === 'text' || t === 'search' || t === 'number') {
                    el.dataset.mdUpgraded = '1';
                    el.setAttribute('autocomplete', 'off');
                    if (el.hasAttribute('data-md-list') || el.hasAttribute('list')) {
                        el.setAttribute('aria-autocomplete', 'list');
                    }
                }
            } else if (el.tagName === 'SELECT') {
                el.dataset.mdUpgraded = '1';
                var btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'w-full p-2 text-base text-left flex items-center justify-between border cat:border-gray-300 cat:bg-gray-50 cat:text-gray-700';
                btn.setAttribute('data-md-select-trigger', '1');
                btn.setAttribute('aria-haspopup', 'listbox');
                var lbl = document.createElement('span');
                lbl.className = 'truncate';
                var caret = document.createElement('span');
                caret.className = 'text-xs cat:text-gray-500 pl-2';
                caret.setAttribute('aria-hidden', 'true');
                caret.textContent = '\u25BE';
                btn.appendChild(lbl);
                btn.appendChild(caret);

                function makeSync(sel, trigger, labelEl) {
                    return function syncSelectTrigger() {
                        var text = 'None';
                        if (sel.selectedIndex >= 0 && sel.options[sel.selectedIndex]) {
                            var opt = sel.options[sel.selectedIndex];
                            text = (opt.textContent || '').trim();
                            if (!text) text = opt.value || 'None';
                        }
                        labelEl.textContent = text;
                        trigger.disabled = !!sel.disabled;
                        trigger.setAttribute('aria-label', text);
                    };
                }
                var syncTrigger = makeSync(el, btn, lbl);
                syncTrigger();

                el.classList.add('sr-only');
                el.style.pointerEvents = 'none';
                el.tabIndex = -1;
                el.setAttribute('aria-hidden', 'true');
                el.parentNode.insertBefore(btn, el.nextSibling);

                (function (sel, trigger, syncFn) {
                    var geoName = sel.getAttribute('data-geo') || '';
                    var isGeoNav = geoName !== '' && geoName !== 'village';
                    function helperKey() {
                        if (isGeoNav) return '__geo_' + geoName;
                        var f = sel.closest('[data-md-field]');
                        var k = f ? (f.getAttribute('data-md-field') || '') : '';
                        return k || (sel.getAttribute('name') || '');
                    }
                    sel.addEventListener('change', syncFn);
                    sel.addEventListener('input', syncFn);
                    sel.addEventListener('invalid', function () {
                        if (isGeoNav) ensureGeoHelper(card, sel);
                        activateHelper(card, helperKey());
                        try { trigger.focus(); } catch (err) {}
                    });
                    trigger.addEventListener('click', function () {
                        if (isGeoNav) ensureGeoHelper(card, sel);
                        var fname = helperKey();
                        activateHelper(card, fname);
                        var hitem = getHelperItem(card, fname);
                        if (hitem) {
                            var flt = hitem.querySelector('[data-md-helper-filter]');
                            var lst = hitem.querySelector('[data-md-rec-list]');
                            if (flt) {
                                try { flt.focus(); } catch (err) {}
                            } else if (lst) {
                                try { lst.focus(); } catch (err2) {}
                            }
                        }
                    });
                    if (window.MutationObserver) {
                        var mo = new MutationObserver(function () {
                            syncFn();
                            var fname = helperKey();
                            if (fname && card._mdActiveHelper === fname) {
                                var hitem = getHelperItem(card, fname);
                                if (hitem) syncHelperForField(card, hitem, form, 'init');
                            }
                        });
                        mo.observe(sel, { childList: true, attributes: true, attributeFilter: ['disabled'] });
                    }
                })(el, btn, syncTrigger);
            }
        }
    }

    // ----------------------------------------------------- helper activation
    function activateHelper(card, name) {
        var items = getHelperItems(card);
        if (!items.length) return;
        var empty = card.querySelector('[data-md-helper-empty]');
        var found = null;
        var wanted = name || '';
        for (var i = 0; i < items.length; ++i) {
            var on = wanted !== '' &&
                items[i].getAttribute('data-md-helper-for') === wanted;
            items[i].classList.toggle('hidden', !on);
            if (on && !found) found = items[i];
        }
        if (found) {
            card._mdActiveHelper = wanted;
            if (empty) empty.classList.add('hidden');
            var form = card.querySelector('[data-md-create-form]');
            syncHelperForField(card, found, wanted, 'activate');
            if (form) captureDraft(card);
        } else {
            card._mdActiveHelper = '';
            if (empty) empty.classList.remove('hidden');
        }
    }

    // ---------------------------------------------------- list helpers (FK etc.)
    function visibleRecItems(list) {
        if (!list) return [];
        var btns = list.querySelectorAll('.md-rec-item');
        var out = [];
        for (var i = 0; i < btns.length; ++i) {
            if (!btns[i].classList.contains('hidden')) out.push(btns[i]);
        }
        return out;
    }

    function setActiveRec(list, target) {
        if (!list) return;
        var btns = list.querySelectorAll('.md-rec-item');
        for (var i = 0; i < btns.length; ++i) {
            btns[i].classList.toggle('md-rec-active', btns[i] === target);
        }
    }

    function filterRecList(list, query) {
        if (!list) return;
        var btns = list.querySelectorAll('.md-rec-item');
        var visible = 0;
        for (var i = 0; i < btns.length; ++i) {
            var val = btns[i].getAttribute('data-md-rec-value') ||
                btns[i].textContent || '';
            var sc = fuzzyScore(query || '', val);
            var show = sc >= 0;
            btns[i].classList.toggle('hidden', !show);
            if (!show) btns[i].classList.remove('md-rec-active');
            if (show) ++visible;
        }
        var empty = list.querySelector('[data-md-rec-empty]');
        if (empty) empty.classList.toggle('hidden', visible > 0);
    }

    function setRecSelection(item, selectedIds) {
        var list = item.querySelector('[data-md-rec-list]');
        if (!list) return;
        var btns = list.querySelectorAll('.md-rec-item');
        for (var i = 0; i < btns.length; ++i) {
            var id = btns[i].getAttribute('data-md-rec-id');
            var val = btns[i].getAttribute('data-md-rec-value');
            var on = false;
            for (var j = 0; j < selectedIds.length; ++j) {
                if (selectedIds[j] === id || selectedIds[j] === val) { on = true; break; }
            }
            btns[i].setAttribute('aria-selected', on ? 'true' : 'false');
            btns[i].classList.toggle('md-rec-selected', on);
        }
    }

    function selectedIdsFor(item, form) {
        var name = item.getAttribute('data-md-helper-for');
        var controls = getFieldControls(form, name);
        if (!controls.length) return [];
        var out = [];
        var prim = controls[0];
        if (prim.tagName === 'SELECT') {
            out.push(prim.value);
            for (var i = 0; i < prim.options.length; ++i) {
                if (prim.options[i].selected) out.push(prim.options[i].textContent.trim());
            }
        } else if (prim.type === 'radio') {
            for (var r = 0; r < controls.length; ++r) {
                if (controls[r].checked) out.push(controls[r].value);
            }
        } else if (prim.type === 'checkbox') {
            if (prim.checked) out.push(prim.value);
            else {
                var off = null;
                var hs = form.querySelectorAll('input[data-md-checkbox-off]');
                for (var h = 0; h < hs.length; ++h) {
                    if (hs[h].getAttribute('name') === name) { off = hs[h]; break; }
                }
                if (off) out.push(off.value);
            }
        } else {
            out.push(prim.value);
        }
        return out;
    }

    function collectRecItems(listEl) {
        var out = [];
        var btns = listEl.querySelectorAll('[data-md-rec-value]');
        for (var i = 0; i < btns.length; ++i) {
            out.push({
                value: btns[i].getAttribute('data-md-rec-value') || '',
                id: btns[i].getAttribute('data-md-rec-id') || '',
                label: (btns[i].textContent || '').trim()
            });
        }
        return out;
    }

    function renderRecItems(listEl, items) {
        var cls, first = listEl.querySelector('.md-rec-item');
            if (first) {
                cls = first.className;
            } else {
                cls = 'md-rec-item block w-full text-left px-1 py-0.5 text-sm leading-snug cat:text-gray-700 cat:hover:bg-gray-300';
            }
        var empty = listEl.querySelector('[data-md-rec-empty]');
        listEl.innerHTML = '';
        for (var i = 0; i < items.length; ++i) {
            var it = items[i];
            var b = document.createElement('button');
            b.type = 'button';
            b.className = cls;
            b.setAttribute('role', 'option');
            b.setAttribute('aria-selected', 'false');
            b.setAttribute('tabindex', '-1');
            b.setAttribute('data-md-rec-value', it.value || '');
            b.setAttribute('data-md-rec-id', it.id || it.value || '');
            b.textContent = it.label || it.value || it.id || '';
            listEl.appendChild(b);
        }
        if (empty) listEl.appendChild(empty);
    }

    // A lazy FK select (cascade) fills its options after md:swapped; bring
    // the helper list up to date with whatever the select currently offers.
    function refreshFkListFromSelect(item, form) {
        if (item.getAttribute('data-md-helper-kind') !== 'fk-list') return;
        var name = item.getAttribute('data-md-helper-for');
        var prim = primaryControl(form, name);
        var list = item.querySelector('[data-md-rec-list]');
        if (!prim || prim.tagName !== 'SELECT' || !list) return;
        var btnCount = list.querySelectorAll('.md-rec-item').length;
        if (btnCount === prim.options.length) {
            // Quick check that ids still line up (cascade can replace the
            // options in place while keeping the count).
            var ok = true;
            var btns = list.querySelectorAll('.md-rec-item');
            for (var i = 0; i < btns.length; ++i) {
                if (btns[i].getAttribute('data-md-rec-id') !== prim.options[i].value) {
                    ok = false;
                    break;
                }
            }
            if (ok) return;
        }
        var items = [];
        var hasEmpty = false;
        for (var o = 0; o < prim.options.length; ++o) {
            var opt = prim.options[o];
            var val = opt.value || '';
            if (val === '') hasEmpty = true;
            items.push({
                value: (opt.textContent || '').trim() || val,
                id: val,
                label: (opt.textContent || '').trim() || val
            });
        }
        if (!hasEmpty) {
            items.unshift({ value: 'None', id: '', label: 'None' });
        }
        renderRecItems(list, items);
    }

    function syncRecHelper(item, form, source) {
        var list = item.querySelector('[data-md-rec-list]');
        if (!list) return;
        refreshFkListFromSelect(item, form);
        var kind = item.getAttribute('data-md-helper-kind');
        var name = item.getAttribute('data-md-helper-for');
        var prim = primaryControl(form, name);
        var filter = item.querySelector('[data-md-helper-filter]');
        if (filter && source === 'field' && prim &&
            prim.tagName === 'INPUT' && (prim.type === 'text' || prim.type === 'search')) {
            if (document.activeElement !== filter) {
                filter.value = prim.value || '';
            }
        }
        filterRecList(list, filter ? filter.value : '');
        setRecSelection(item, selectedIdsFor(item, form));
        if (kind === 'input-select' || kind === 'fk-list' || kind === 'choices') {
            // Keep at least the current selection visible if filtering hid it.
        }
    }

    // ------------------------------------------------------ textarea helper
    function syncTextareaHelper(item, form) {
        var helper = item.querySelector('[data-md-helper-textarea]');
        var name = item.getAttribute('data-md-helper-for');
        var left = primaryControl(form, name);
        if (!helper || !left) return;
        if (helper.value !== left.value) helper.value = left.value || '';
        if (item.dataset.mdTextareaBound === '1') return;
        item.dataset.mdTextareaBound = '1';
        left.addEventListener('input', function () {
            if (helper.value !== left.value) helper.value = left.value || '';
        });
        helper.addEventListener('input', function () {
            if (left.value === helper.value) return;
            var flag = item._mdSyncing;
            item._mdSyncing = true;
            left.value = helper.value || '';
            left.dispatchEvent(new Event('input', { bubbles: true }));
            item._mdSyncing = flag;
        });
    }

    // --------------------------------------------------------- image helper
    function syncImageHelper(card, item, form) {
        var img = item.querySelector('[data-md-helper-img]');
        if (!img) return;
        var name = item.getAttribute('data-md-helper-for');
        var field = null;
        var fields = form.querySelectorAll('[data-md-field]');
        for (var i = 0; i < fields.length; ++i) {
            if (fields[i].getAttribute('data-md-field') === name) {
                field = fields[i];
                break;
            }
        }
        var wrap = field ? field.querySelector('[data-img-upload]') : null;
        var preview = wrap ? wrap.querySelector('[data-img-preview]') : null;
        var empty = item.querySelector('[data-md-helper-img-empty]');

        function setUrl(url) {
            if (url && String(url).trim() !== '') {
                if (img.getAttribute('src') !== url) img.src = url;
                img.classList.remove('hidden');
                if (empty) empty.classList.add('hidden');
            } else {
                img.removeAttribute('src');
                img.classList.add('hidden');
                if (empty) empty.classList.remove('hidden');
            }
        }

        var initial = preview ? preview.getAttribute('src') : '';
        setUrl(initial || '');
        if (wrap && item.dataset.mdImgBound !== '1') {
            item.dataset.mdImgBound = '1';
            wrap.addEventListener('md:img', function (e) {
                setUrl((e.detail && e.detail.url) || '');
            });
            var file = wrap.querySelector('input[type="file"]');
            if (file) {
                file.addEventListener('change', function () {
                    setTimeout(function () {
                        if (preview && preview.getAttribute('src')) {
                            setUrl(preview.getAttribute('src'));
                        } else {
                            setUrl('');
                        }
                    }, 0);
                });
            }
        }
    }

    // ---------------------------------------------------------- date helper
    function isValidYmd(y, m, d) {
        y = Number(y); m = Number(m); d = Number(d);
        if (!isFinite(y) || !isFinite(m) || !isFinite(d)) return false;
        if (y < 1 || y > 9999 || m < 1 || m > 12 || d < 1 || d > 31) return false;
        var dt = new Date(0);
        dt.setFullYear(y, m - 1, d);
        return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
    }

    function parseDateText(raw) {
        var s = String(raw == null ? '' : raw).trim();
        var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
        if (!m) return null;
        var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
        if (!isValidYmd(y, mo, d)) return null;
        return String(y).padStart(4, '0') + '-' + pad2(mo) + '-' + pad2(d);
    }

    function parseCanonicalDate(raw) {
        var s = String(raw == null ? '' : raw).trim();
        if (!s) return null;
        return parseDateText(s);
    }

    function markSelectedBtns(container, attrName, value) {
        if (!container) return;
        var btns = container.querySelectorAll('button[' + attrName + ']');
        for (var i = 0; i < btns.length; ++i) {
            var on = value !== '' && btns[i].getAttribute(attrName) === value;
            btns[i].setAttribute('aria-selected', on ? 'true' : 'false');
            btns[i].classList.toggle('cat:bg-blue', on);
            btns[i].classList.toggle('cat:text-gray-50', on);
            btns[i].classList.toggle('cat:bg-gray-50', !on);
            btns[i].classList.toggle('cat:text-gray-700', !on);
        }
    }

    function syncDateHelper(item, form, source) {
        void source;
        var box = item.querySelector('[data-md-helper-date]');
        if (!box) return;
        var name = item.getAttribute('data-md-helper-for');
        var left = primaryControl(form, name);
        var text = box.querySelector('[data-md-date-text]');
        var dayList = box.querySelector('[data-md-date-day-list]');
        var monthList = box.querySelector('[data-md-date-month-list]');
        var year = box.querySelector('[data-md-date-year]');
        var yearDec = box.querySelector('[data-md-date-year-dec]');
        var yearInc = box.querySelector('[data-md-date-year-inc]');
        var today = box.querySelector('[data-md-date-today]');
        if (!left || !text || !dayList || !monthList || !year) return;

        function setPickers(canonical) {
            if (canonical) {
                var p = canonical.split('-');
                year.value = String(Number(p[0]));
                item._mdDateMonth = p[1];
                item._mdDateDay = p[2];
                markSelectedBtns(monthList, 'data-md-date-month', p[1]);
                markSelectedBtns(dayList, 'data-md-date-day', p[2]);
            } else {
                year.value = '';
                item._mdDateMonth = '';
                item._mdDateDay = '';
                markSelectedBtns(monthList, 'data-md-date-month', '');
                markSelectedBtns(dayList, 'data-md-date-day', '');
            }
        }

        function setLeft(canonical) {
            var disp = canonical || '';
            if (left.value === disp) return;
            var flag = item._mdSyncing;
            item._mdSyncing = true;
            left.value = disp;
            left.dispatchEvent(new Event('input', { bubbles: true }));
            left.dispatchEvent(new Event('change', { bubbles: true }));
            item._mdSyncing = flag;
        }

        function commitPickers() {
            var yv = year.value.trim();
            var mv = item._mdDateMonth || '';
            var dv = item._mdDateDay || '';
            if (yv !== '' && mv !== '' && dv !== '') {
                var canon = parseDateText(yv + '-' + mv + '-' + dv);
                if (canon) {
                    setPickers(canon);
                    text.value = canon;
                    setLeft(canon);
                    return;
                }
            }
            text.value = '';
            setLeft('');
        }

        function readFieldToHelper() {
            var canon = parseCanonicalDate(left.value);
            var textFocused = document.activeElement === text;
            var leftFocused = document.activeElement === left;
            if (canon) {
                if (!leftFocused && left.value !== canon) left.value = canon;
                setPickers(canon);
                if (!textFocused && text.value !== canon) text.value = canon;
            } else {
                setPickers(null);
                if (!textFocused && text.value !== '') text.value = '';
            }
        }

        readFieldToHelper();
        if (item.dataset.mdDateBound === '1') return;
        item.dataset.mdDateBound = '1';

        text.addEventListener('input', function () {
            var raw = text.value;
            if (raw.trim() === '') {
                setPickers(null);
                setLeft('');
                return;
            }
            var canon = parseDateText(raw);
            if (canon) {
                setPickers(canon);
                setLeft(canon);
            }
        });
        text.addEventListener('blur', function () {
            var canon = parseDateText(text.value);
            if (canon) {
                text.value = canon;
                setPickers(canon);
                setLeft(canon);
            } else {
                var fallback = parseCanonicalDate(left.value);
                if (fallback) {
                    text.value = fallback;
                } else {
                    text.value = '';
                    setPickers(null);
                }
            }
        });
        monthList.addEventListener('click', function (e) {
            var btn = e.target.closest ? e.target.closest('button[data-md-date-month]') : null;
            if (!btn) return;
            item._mdDateMonth = btn.getAttribute('data-md-date-month') || '';
            markSelectedBtns(monthList, 'data-md-date-month', item._mdDateMonth);
            commitPickers();
        });
        dayList.addEventListener('click', function (e) {
            var btn = e.target.closest ? e.target.closest('button[data-md-date-day]') : null;
            if (!btn) return;
            item._mdDateDay = btn.getAttribute('data-md-date-day') || '';
            markSelectedBtns(dayList, 'data-md-date-day', item._mdDateDay);
            commitPickers();
        });
        year.addEventListener('input', commitPickers);
        year.addEventListener('change', commitPickers);
        if (yearDec) {
            yearDec.addEventListener('click', function () {
                var cur = Number(year.value);
                if (!isFinite(cur) || cur < 1900) cur = new Date().getFullYear();
                year.value = String(Math.max(1900, cur - 1));
                commitPickers();
            });
        }
        if (yearInc) {
            yearInc.addEventListener('click', function () {
                var cur = Number(year.value);
                if (!isFinite(cur) || cur < 1900) cur = new Date().getFullYear();
                year.value = String(Math.min(2200, cur + 1));
                commitPickers();
            });
        }
        if (today) {
            today.addEventListener('click', function () {
                var now = new Date();
                var canon = String(now.getFullYear()).padStart(4, '0') + '-' +
                    pad2(now.getMonth() + 1) + '-' + pad2(now.getDate());
                setPickers(canon);
                text.value = canon;
                setLeft(canon);
            });
        }
        left.addEventListener('blur', function () {
            var canon = parseCanonicalDate(left.value);
            if (canon) {
                left.value = canon;
                setPickers(canon);
                text.value = canon;
            } else if (left.value.trim() === '') {
                setPickers(null);
                text.value = '';
            }
        });
        left.addEventListener('input', function () {
            if (item._mdSyncing) return;
            readFieldToHelper();
        });
        left.addEventListener('change', function () {
            if (item._mdSyncing) return;
            readFieldToHelper();
        });
    }

    // ---------------------------------------------------------- time helper
    function parseTimeText(raw) {
        var s = String(raw == null ? '' : raw).trim();
        if (!s) return null;
        var m = s.match(/^(\d{1,2}):(\d{1,2})(?:\s*([AaPp][Mm]))?$/);
        if (!m) return null;
        var h = Number(m[1]), mi = Number(m[2]);
        var ap = m[3] ? m[3].toUpperCase() : '';
        if (mi < 0 || mi > 59) return null;
        if (ap) {
            if (h < 1 || h > 12) return null;
            if (ap === 'AM') {
                if (h === 12) h = 0;
            } else if (h !== 12) {
                h += 12;
            }
        } else if (h < 0 || h > 23) {
            return null;
        }
        return pad2(h) + ':' + pad2(mi);
    }

    function canonicalFieldTime(raw) {
        var s = String(raw == null ? '' : raw).trim();
        if (!s) return null;
        var m = s.match(/^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/);
        if (!m) return null;
        var h = Number(m[1]), mi = Number(m[2]);
        if (h < 0 || h > 23 || mi < 0 || mi > 59) return null;
        return pad2(h) + ':' + pad2(mi);
    }

    function timeTo12(canonical) {
        if (!canonical) return null;
        var m = canonical.match(/^(\d{2}):(\d{2})$/);
        if (!m) return null;
        var h = Number(m[1]);
        var period = h < 12 ? 'AM' : 'PM';
        var h12 = h % 12;
        if (h12 === 0) h12 = 12;
        return { hour: String(h12), minute: m[2], period: period };
    }

    function syncTimeHelper(item, form, source) {
        void source;
        var box = item.querySelector('[data-md-helper-time]');
        if (!box) return;
        var name = item.getAttribute('data-md-helper-for');
        var left = primaryControl(form, name);
        var text = box.querySelector('[data-md-time-text]');
        var hourList = box.querySelector('[data-md-time-hour-list]');
        var minuteList = box.querySelector('[data-md-time-minute-list]');
        var periodList = box.querySelector('[data-md-time-period-list]');
        var nowBtn = box.querySelector('[data-md-time-now]');
        if (!left || !text || !hourList || !minuteList || !periodList) return;

        function formatTime12(canonical) {
            var t = timeTo12(canonical);
            if (!t) return '';
            return pad2(t.hour) + ':' + t.minute + ' ' + t.period;
        }

        function setPickers(canonical) {
            var t = timeTo12(canonical);
            if (t) {
                item._mdTimeHour = t.hour;
                item._mdTimeMinute = t.minute;
                item._mdTimePeriod = t.period;
                markSelectedBtns(hourList, 'data-md-time-hour', t.hour);
                markSelectedBtns(minuteList, 'data-md-time-minute', t.minute);
                markSelectedBtns(periodList, 'data-md-time-period', t.period);
            } else {
                item._mdTimeHour = '';
                item._mdTimeMinute = '';
                item._mdTimePeriod = '';
                markSelectedBtns(hourList, 'data-md-time-hour', '');
                markSelectedBtns(minuteList, 'data-md-time-minute', '');
                markSelectedBtns(periodList, 'data-md-time-period', '');
            }
        }

        function setLeft(canonical) {
            if (left.value === canonical) return;
            var flag = item._mdSyncing;
            item._mdSyncing = true;
            left.value = canonical;
            left.dispatchEvent(new Event('input', { bubbles: true }));
            left.dispatchEvent(new Event('change', { bubbles: true }));
            item._mdSyncing = flag;
        }

        function commitPickers() {
            var hv = item._mdTimeHour || '';
            var mv = item._mdTimeMinute || '';
            var pv = item._mdTimePeriod || '';
            if (hv !== '' && mv !== '' && pv !== '') {
                var h = Number(hv);
                var mi = Number(mv);
                if (h >= 1 && h <= 12 && mi >= 0 && mi <= 59) {
                    var h24 = h % 12;
                    if (pv === 'PM') h24 += 12;
                    var canon = pad2(h24) + ':' + pad2(mi);
                    var disp = formatTime12(canon);
                    setPickers(canon);
                    text.value = disp;
                    setLeft(disp);
                    return;
                }
            }
            text.value = '';
            setLeft('');
        }

        function readFieldToHelper() {
            var canon = canonicalFieldTime(left.value) || parseTimeText(left.value);
            var leftFocused = document.activeElement === left;
            var textFocused = document.activeElement === text;
            if (canon) {
                var disp = formatTime12(canon);
                if (!leftFocused && left.value !== disp) left.value = disp;
                setPickers(canon);
                if (!textFocused && text.value !== disp) text.value = disp;
            } else {
                setPickers(null);
                if (!textFocused && text.value !== '') text.value = '';
            }
        }

        readFieldToHelper();
        if (item.dataset.mdTimeBound === '1') return;
        item.dataset.mdTimeBound = '1';

        text.addEventListener('input', function () {
            var raw = text.value;
            if (raw.trim() === '') {
                setPickers(null);
                setLeft('');
                return;
            }
            var canon = parseTimeText(raw);
            if (canon) {
                var disp = formatTime12(canon);
                setPickers(canon);
                setLeft(disp);
            }
        });
        text.addEventListener('blur', function () {
            var canon = parseTimeText(text.value);
            if (canon) {
                var disp = formatTime12(canon);
                text.value = disp;
                setPickers(canon);
                setLeft(disp);
            } else {
                var fallback = canonicalFieldTime(left.value) || parseTimeText(left.value);
                if (fallback) {
                    text.value = formatTime12(fallback);
                } else {
                    text.value = '';
                    setPickers(null);
                }
            }
        });
        hourList.addEventListener('click', function (e) {
            var btn = e.target.closest ? e.target.closest('button[data-md-time-hour]') : null;
            if (!btn) return;
            item._mdTimeHour = btn.getAttribute('data-md-time-hour') || '';
            markSelectedBtns(hourList, 'data-md-time-hour', item._mdTimeHour);
            commitPickers();
        });
        minuteList.addEventListener('click', function (e) {
            var btn = e.target.closest ? e.target.closest('button[data-md-time-minute]') : null;
            if (!btn) return;
            item._mdTimeMinute = btn.getAttribute('data-md-time-minute') || '';
            markSelectedBtns(minuteList, 'data-md-time-minute', item._mdTimeMinute);
            commitPickers();
        });
        periodList.addEventListener('click', function (e) {
            var btn = e.target.closest ? e.target.closest('button[data-md-time-period]') : null;
            if (!btn) return;
            item._mdTimePeriod = btn.getAttribute('data-md-time-period') || '';
            markSelectedBtns(periodList, 'data-md-time-period', item._mdTimePeriod);
            commitPickers();
        });
        if (nowBtn) {
            nowBtn.addEventListener('click', function () {
                var now = new Date();
                var canon = pad2(now.getHours()) + ':' + pad2(now.getMinutes());
                var disp = formatTime12(canon);
                setPickers(canon);
                text.value = disp;
                setLeft(disp);
            });
        }
        left.addEventListener('blur', function () {
            var canon = canonicalFieldTime(left.value) || parseTimeText(left.value);
            if (canon) {
                var disp = formatTime12(canon);
                left.value = disp;
                setPickers(canon);
                text.value = disp;
            } else if (left.value.trim() === '') {
                setPickers(null);
                text.value = '';
            }
        });
        left.addEventListener('input', function () {
            if (item._mdSyncing) return;
            readFieldToHelper();
        });
        left.addEventListener('change', function () {
            if (item._mdSyncing) return;
            readFieldToHelper();
        });
    }

    // ---------------------------------------------------- sync dispatcher
    function syncHelperForField(card, item, name, source) {
        if (!item) return;
        if (item._mdTargetSelect) {
            syncTargetSelectHelper(item);
            return;
        }
        var form = card.querySelector('[data-md-create-form]');
        if (!form) return;
        if (!name) name = item.getAttribute('data-md-helper-for');
        var kind = item.getAttribute('data-md-helper-kind');
        if (kind === 'textarea') {
            syncTextareaHelper(item, form);
        } else if (kind === 'img') {
            syncImageHelper(card, item, form);
        } else if (kind === 'fk-list' || kind === 'input-select' || kind === 'choices') {
            syncRecHelper(item, form, source || '');
        } else if (kind === 'date') {
            syncDateHelper(item, form, source || '');
        } else if (kind === 'time') {
            syncTimeHelper(item, form, source || '');
        }
    }

    // Apply a recommendation/option-list choice to the matching left control.
    function applyRecChoice(item, recValue, recId) {
        if (item._mdTargetSelect) {
            var sel = item._mdTargetSelect;
            sel.value = recId;
            sel.dispatchEvent(new Event('input', { bubbles: true }));
            sel.dispatchEvent(new Event('change', { bubbles: true }));
            syncTargetSelectHelper(item);
            return;
        }
        var form = item.closest('form');
        if (!form) return;
        var name = item.getAttribute('data-md-helper-for');
        var controls = getFieldControls(form, name);
        if (!controls.length) return;
        var prim = controls[0];
        var kind = item.getAttribute('data-md-helper-kind');
        if (prim.tagName === 'SELECT') {
            var picked = null;
            for (var i = 0; i < prim.options.length; ++i) {
                if (prim.options[i].value === recId) { picked = prim.options[i].value; break; }
            }
            if (picked === null) {
                for (var j = 0; j < prim.options.length; ++j) {
                    if (prim.options[j].value === recValue ||
                        (prim.options[j].textContent || '').trim() === recValue) {
                        picked = prim.options[j].value;
                        break;
                    }
                }
            }
            if (picked !== null) {
                prim.value = picked;
                prim.dispatchEvent(new Event('input', { bubbles: true }));
                prim.dispatchEvent(new Event('change', { bubbles: true }));
            }
        } else if (prim.type === 'radio') {
            for (var r = 0; r < controls.length; ++r) {
                if (controls[r].value === recId || controls[r].value === recValue) {
                    controls[r].checked = true;
                    controls[r].dispatchEvent(new Event('change', { bubbles: true }));
                    controls[r].dispatchEvent(new Event('input', { bubbles: true }));
                    break;
                }
            }
        } else if (prim.type === 'checkbox') {
            var off = null;
            var hs = form.querySelectorAll('input[data-md-checkbox-off]');
            for (var h = 0; h < hs.length; ++h) {
                if (hs[h].getAttribute('name') === name) { off = hs[h]; break; }
            }
            var onVal = prim.value;
            var offVal = off ? off.value : '';
            var checked = prim.checked;
            if (recId === onVal || recValue === onVal) checked = true;
            else if (recId === offVal || recValue === offVal ||
                     recId === '0' || recId === 'false') checked = false;
            prim.checked = checked;
            prim.dispatchEvent(new Event('input', { bubbles: true }));
            prim.dispatchEvent(new Event('change', { bubbles: true }));
        } else {
            prim.value = recValue;
            prim.dispatchEvent(new Event('input', { bubbles: true }));
            prim.dispatchEvent(new Event('change', { bubbles: true }));
        }
        // Re-sync/activate the helper item after the fill.
        var card = item.closest('[data-md-create-card]');
        if (card) syncHelperForField(card, item, name, 'helper');
    }

    // ----------------------------------------------------- card wiring
    function initCreateCard(card) {
        if (card.dataset.mdCreateInit === '1') return;
        card.dataset.mdCreateInit = '1';
        var form = card.querySelector('[data-md-create-form]');
        if (!form) return;
        card._mdLastToggleState = !!card.open;
        upgradeCreateControls(card);

        // Prime/warm the recommendation cache and show cached entries if
        // the server list is ever missing (offline/swap fallbacks).
        var lists = card.querySelectorAll('[data-md-rec-list]');
        for (var li = 0; li < lists.length; ++li) {
            var listEl = lists[li];
            var item = listEl.closest('[data-md-helper-item]');
            var cacheKey = item ? item.getAttribute('data-md-cache-key') : '';
            if (!cacheKey) cacheKey = item ? item.getAttribute('data-md-helper-for') : '';
            var domItems = collectRecItems(listEl);
            if (domItems.length) {
                cacheSet('rec:' + cacheKey, domItems);
            } else {
                var cached = cacheGet('rec:' + cacheKey);
                if (Array.isArray(cached) && cached.length) renderRecItems(listEl, cached);
            }
        }

        // Initial helper state: neutral empty state until a field is active.
        var items = getHelperItems(card);
        for (var hi = 0; hi < items.length; ++hi) {
            var hkind = items[hi].getAttribute('data-md-helper-kind');
            syncHelperForField(card, items[hi], items[hi].getAttribute('data-md-helper-for'), 'init');
            if (hkind === 'textarea') syncTextareaHelper(items[hi], form);
        }

        // Restore draft for this scope (same-scope #mc-root swap) after
        // helpers/listeners exist.
        var scope = form.getAttribute('data-md-scope') || '';
        var savedDraft = drafts[scope] || null;
        if (savedDraft) {
            applyDraft(card, savedDraft);
        }
        syncCardAria(card);
        activateHelper(card, savedDraft ? (savedDraft.active || '') : '');
        if (savedDraft && savedDraft.open) {
            setCardOpen(card, true, { noFocus: true });
        }

        // Summary is the trigger; intercept client-side so open/close is
        // synchronous and focus returns cleanly. Without JS <details> works.
        var summary = card.querySelector('[data-md-create-toggle]');
        if (summary) {
            summary.addEventListener('click', function (e) {
                if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                setCardOpen(card, !card.open);
            });
        }
        card.addEventListener('toggle', function () {
            if (card._mdLastToggleState === !!card.open) return;
            setCardOpen(card, !!card.open);
        });

        var minBtns = card.querySelectorAll('[data-md-create-minimize]');
        for (var mi = 0; mi < minBtns.length; ++mi) {
            minBtns[mi].addEventListener('click', function (e) {
                if (e) e.preventDefault();
                minimizeCard(card);
            });
        }

        // Left-pane activation: click/focus a field to show its helper.
        form.addEventListener('focusin', function (e) {
            var field = e.target.closest ? e.target.closest('[data-md-field]') : null;
            if (!field) return;
            if (field.closest('[data-md-create-helper]')) return;
            activateHelper(card, field.getAttribute('data-md-field'));
        });
        form.addEventListener('click', function (e) {
            var field = e.target.closest ? e.target.closest('[data-md-field]') : null;
            if (!field) return;
            if (field.closest('[data-md-create-helper]')) return;
            activateHelper(card, field.getAttribute('data-md-field'));
        });

        // Left-field changes: capture draft + refresh the active helper.
        function onFieldEvent(e) {
            var t = e.target;
            if (!t || !t.closest) return;
            if (t.closest('[data-md-create-helper]')) return;
            var field = t.closest('[data-md-field]');
            if (!field && !(t.type === 'file')) return;
            var name = (field && field.getAttribute('data-md-field')) ||
                t.getAttribute('name');
            captureDraft(card);
            if (!name) return;
            var hitem = getHelperItem(card, name);
            if (!hitem) return;
            if (hitem._mdSyncing) return;
            syncHelperForField(card, hitem, name, 'field');
        }
        form.addEventListener('input', onFieldEvent);
        form.addEventListener('change', onFieldEvent);
        form.addEventListener('md:img', function () {
            captureDraft(card);
            var active = card._mdActiveHelper;
            if (active) {
                var hitem = getHelperItem(card, active);
                if (hitem) syncHelperForField(card, hitem, active, 'field');
            }
        });

        // Reset returns the dialog to a clean draft + neutral helper.
        form.addEventListener('reset', function () {
            setTimeout(function () {
                delete drafts[scope];
                card._mdActiveHelper = '';
                var prov = form.querySelector('[data-md-create-fields] select[data-geo="province"]');
                if (prov) {
                    prov.value = '';
                    prov.dispatchEvent(new Event('change', { bubbles: true }));
                }
                var sels = form.querySelectorAll('[data-md-create-fields] select');
                for (var si = 0; si < sels.length; ++si) {
                    sels[si].dispatchEvent(new Event('change', { bubbles: true }));
                }
                var files = form.querySelectorAll('[data-md-create-fields] input[type="file"]');
                for (var fi = 0; fi < files.length; ++fi) {
                    files[fi].dispatchEvent(new Event('change', { bubbles: true }));
                }
                activateHelper(card, '');
                var hitems = getHelperItems(card);
                for (var i = 0; i < hitems.length; ++i) {
                    syncHelperForField(card, hitems[i],
                        hitems[i].getAttribute('data-md-helper-for'), 'init');
                }
                captureDraft(card);
            }, 0);
        });

        // Capture visual 12h draft first, then convert time inputs to 24h for FormData.
        form.addEventListener('submit', function () {
            captureDraft(card);
            var tinputs = form.querySelectorAll('[data-md-create-fields] [data-md-time-input]');
            for (var ti = 0; ti < tinputs.length; ++ti) {
                var canon = canonicalFieldTime(tinputs[ti].value) || parseTimeText(tinputs[ti].value);
                if (canon) tinputs[ti].value = canon;
            }
            pendingSubmit[scope] = true;
        });

        form.addEventListener('md:submit-failed', function () {
            var tinputs = form.querySelectorAll('[data-md-create-fields] [data-md-time-input]');
            for (var ti = 0; ti < tinputs.length; ++ti) {
                var canon = canonicalFieldTime(tinputs[ti].value) || parseTimeText(tinputs[ti].value);
                if (canon) tinputs[ti].value = formatTime12(canon);
            }
        });

        // Helper controls -------------------------------------------------
        // Textarea/date/time listeners are bound by sync*Helper; below we
        // wire the list filter/click and Today/Now buttons via delegation.
        var hitems = getHelperItems(card);
        for (var ii = 0; ii < hitems.length; ++ii) {
            var h = hitems[ii];
            var filter = h.querySelector('[data-md-helper-filter]');
            if (filter) {
                filter.addEventListener('input', function () {
                    var itemEl = this.closest('[data-md-helper-item]');
                    var list = itemEl ? itemEl.querySelector('[data-md-rec-list]') : null;
                    filterRecList(list, this.value);
                    setActiveRec(list, null);
                });
            }
            var todayBtn = h.querySelector('[data-md-date-today]');
            var nowBtn = h.querySelector('[data-md-time-now]');
            // Listeners bound inside syncDateHelper/syncTimeHelper on first
            // init; make sure they are bound even before activation.
            if (h.getAttribute('data-md-helper-kind') === 'date') {
                syncDateHelper(h, form, 'init');
            } else if (h.getAttribute('data-md-helper-kind') === 'time') {
                syncTimeHelper(h, form, 'init');
            }
            if (todayBtn && !todayBtn.dataset.mdBound) {
                // handled by syncDateHelper (bound flag on item)
                todayBtn.dataset.mdBound = '1';
            }
            if (nowBtn && !nowBtn.dataset.mdBound) {
                nowBtn.dataset.mdBound = '1';
            }
        }

        activateHelper(card, card._mdActiveHelper || '');
    }

    function initCreateCards() {
        var cards = document.querySelectorAll('[data-md-create-card]');
        if (cards.length) {
            var firstForm = cards[0].querySelector('[data-md-create-form]');
            if (lastScope === null && firstForm) {
                lastScope = firstForm.getAttribute('data-md-scope') || '';
            }
        }
        for (var i = 0; i < cards.length; ++i) initCreateCard(cards[i]);
    }

    // Capture every card before ListExpandSwitcher replaces #mc-root.
    document.addEventListener('md:before-swap', function () {
        var cards = document.querySelectorAll('[data-md-create-card]');
        for (var i = 0; i < cards.length; ++i) {
            if (cards[i].dataset.mdCreateInit === '1') captureDraft(cards[i]);
        }
    });

    // A rejected submit (400/409/413/500) keeps the dialog and its draft;
    // clear the pending flag so a later same-scope swap doesn't discard it.
    document.addEventListener('md:submit-failed', function (e) {
        var form = e.target && e.target.closest
            ? e.target.closest('[data-md-create-form]') : null;
        var scope = form ? form.getAttribute('data-md-scope') : '';
        if (scope && pendingSubmit[scope]) delete pendingSubmit[scope];
    });

    function onSwapped() {
        var firstCard = document.querySelector('[data-md-create-card]');
        var firstForm = firstCard ? firstCard.querySelector('[data-md-create-form]') : null;
        var newScope = firstForm ? (firstForm.getAttribute('data-md-scope') || '') : null;
        if (newScope !== lastScope) {
            // Swapped to a different master: drop all old drafts.
            drafts = {};
        }
        lastScope = newScope;
        if (newScope !== null && pendingSubmit[newScope]) {
            delete drafts[newScope];
        }
        pendingSubmit = {};
        stripNativeDatalists();
        initCreateCards();
    }

    // ---------------------------------------------------- helper event routing
    document.addEventListener('focusin', function (e) {
        var b = e.target && e.target.closest ? e.target.closest('.md-rec-item') : null;
        if (!b) return;
        var list = b.closest('[data-md-rec-list]');
        setActiveRec(list, b);
        var item = b.closest('[data-md-helper-item]');
        if (item) {
            var card = b.closest('[data-md-create-card]');
            var form = card ? card.querySelector('[data-md-create-form]') : null;
            if (card && form && item.getAttribute('data-md-helper-kind') === 'fk-list') {
                refreshFkListFromSelect(item, form);
                filterRecList(list,
                    (item.querySelector('[data-md-helper-filter]') || {}).value || '');
            }
        }
    });

    document.addEventListener('click', function (e) {
        var b = e.target && e.target.closest ? e.target.closest('.md-rec-item') : null;
        if (!b) return;
        var list = b.closest('[data-md-rec-list]');
        var item = b.closest('[data-md-helper-item]');
        if (!list || !item) return;
        var recValue = b.getAttribute('data-md-rec-value') || '';
        var recId = b.getAttribute('data-md-rec-id');
        if (recId === null) recId = recValue;
        applyRecChoice(item, recValue, recId);
        // Keep keyboard ownership on the listbox container (options are
        // tabindex=-1 so Tab still walks past the whole list).
        try { list.focus({ preventScroll: true }); }
        catch (err) { try { list.focus(); } catch (err2) {} }
    });

    // Helper option-list keyboard nav (ArrowUp/ArrowDown/Home/End/Enter).
    // Focus stays on the filter input or the listbox itself; option buttons
    // are tabindex=-1 and only receive the visual active highlight.
    document.addEventListener('keydown', function (e) {
        var t = e.target;
        if (!t || !t.closest) return;
        var item = t.closest('[data-md-helper-item]');
        if (!item) return;
        var list = item.querySelector('[data-md-rec-list]');
        if (!list) return;
        var key = e.key;
        if (key !== 'ArrowDown' && key !== 'ArrowUp' &&
            key !== 'Enter' && key !== 'Home' && key !== 'End') return;
        var filter = item.querySelector('[data-md-helper-filter]');
        var onFilter = !!(filter && t === filter);
        var onList = t === list;
        var onItem = !!(t.classList && t.classList.contains('md-rec-item'));
        if (!onFilter && !onList && !onItem) return;
        var vis = visibleRecItems(list);
        if (!vis.length) {
            if (key !== 'Enter' || onFilter) e.preventDefault();
            return;
        }
        if (key === 'ArrowDown' || key === 'ArrowUp' ||
            key === 'Home' || key === 'End') {
            e.preventDefault();
            var active = list.querySelector('.md-rec-item.md-rec-active');
            var cur = vis.indexOf(active);
            if (onItem && cur < 0) cur = vis.indexOf(t);
            var next;
            if (key === 'Home') next = 0;
            else if (key === 'End') next = vis.length - 1;
            else if (cur < 0) next = key === 'ArrowDown' ? 0 : vis.length - 1;
            else next = (cur + (key === 'ArrowDown' ? 1 : -1) + vis.length) % vis.length;
            setActiveRec(list, vis[next]);
            if (vis[next].scrollIntoView) {
                try { vis[next].scrollIntoView({ block: 'nearest' }); }
                catch (err) {}
            }
            if (onFilter) {
                try { filter.focus(); } catch (err2) {}
            } else {
                try { list.focus(); } catch (err3) {}
            }
            return;
        }
        if (key === 'Enter') {
            var target = onItem ? t :
                (list.querySelector('.md-rec-item.md-rec-active') || vis[0]);
            if (target && !target.classList.contains('hidden')) {
                e.preventDefault();
                target.click();
                if (!onFilter) {
                    try { list.focus(); } catch (err4) {}
                }
            }
        }
    });

    // Overlay keyboard handling: Escape minimizes (unless fuzzy menu is
    // open), Tab/Shift+Tab cycles inside the dialog.
    document.addEventListener('keydown', function (e) {
        if (e.defaultPrevented) return;
        if (document.querySelector('[data-iu-modal]:not([hidden])')) return;
        var cards = document.querySelectorAll('[data-md-create-card][open]');
        if (!cards.length) return;
        var card = cards[0];
        var form = card.querySelector('[data-md-create-form]');
        if (!form) return;
        if (e.key === 'Escape') {
            if (menuCtx) return;
            e.preventDefault();
            e.stopPropagation();
            minimizeCard(card);
            return;
        }
        if (e.key === 'Tab') {
            var focusable = getFocusable(form);
            if (!focusable.length) {
                e.preventDefault();
                try { form.focus(); } catch (err) {}
                return;
            }
            var active = document.activeElement;
            var idx = focusable.indexOf(active);
            if (idx === -1) {
                e.preventDefault();
                try { (e.shiftKey ? focusable[focusable.length - 1] : focusable[0]).focus(); }
                catch (err2) {}
                return;
            }
            if (!e.shiftKey && idx === focusable.length - 1) {
                e.preventDefault();
                try { focusable[0].focus(); } catch (err3) {}
            } else if (e.shiftKey && idx === 0) {
                e.preventDefault();
                try { focusable[focusable.length - 1].focus(); } catch (err4) {}
            }
        }
    });

    // Popup fuzzy menu keyboard handling (existing Task 1 behaviour).
    document.addEventListener('keydown', function (e) {
        var t = e.target;
        if (!t || !t.matches) return;
        if (t.matches('select[data-md-fuzzy-select]')) {
            if (e.key && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
                selectBuffer += e.key;
                clearTimeout(selectBufferTimer);
                selectBufferTimer = setTimeout(function () { selectBuffer = ''; }, 900);
                e.preventDefault();
                openSelectMenu(t, selectBuffer);
                return;
            }
            if (e.key === 'Backspace' && selectBuffer) {
                selectBuffer = selectBuffer.slice(0, -1);
                e.preventDefault();
                openSelectMenu(t, selectBuffer);
                return;
            }
        }
        if (menuCtx && menuCtx.target === t) {
            if (e.key === 'ArrowDown') { e.preventDefault(); moveActive(1); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); moveActive(-1); }
            else if (e.key === 'Enter' && menuCtx.active >= 0 && menuCtx.filtered[menuCtx.active]) {
                e.preventDefault();
                chooseMenuValue(menuCtx.filtered[menuCtx.active].value);
            } else if (e.key === 'Escape') {
                e.preventDefault();
                hideMenu();
            }
        } else if (e.key === 'Escape' && menuCtx) {
            e.preventDefault();
            hideMenu();
        }
    });

    window.mdFuzzy = {
        score: fuzzyScore,
        filter: filterStrings,
        cacheGet: cacheGet,
        cacheSet: cacheSet,
        openInputMenu: openInputMenu,
        openSelectMenu: openSelectMenu,
        hideMenu: hideMenu,
    };

    // No DOMContentLoaded auto-run (deviation from webc_pos, required by
    // React): stripNativeDatalists/initCreateCards mutate React-managed
    // inputs before hydration -> attribute mismatch. app/ui/page-init.tsx
    // sets __linaHydrated + dispatches md:swapped in useEffect (post-hydration);
    // if this defer script arrives after that effect, init here instead.
    document.addEventListener('md:swapped', onSwapped);
    if (window.__linaHydrated) onSwapped();
})();
