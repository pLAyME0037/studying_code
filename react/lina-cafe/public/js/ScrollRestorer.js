// Instant scroll restoration for the main data pane and route changes.
//
// Positions are cached per URL (pathname + query) in sessionStorage and in
// memory. Restores assign scrollTop directly -- no smooth scrolling and no
// deferred animation -- so a route change or a master-child fragment swap
// lands at the cached position immediately. The sidebar keeps its own
// global cached position (SidebarManager.saveScroll/restoreScroll).
(function () {
    var PREFIX = 'webc-scroll:';
    var mem = {};

    function mainEl() {
        return document.querySelector('main');
    }

    function currentKey() {
        return location.pathname + location.search;
    }

    function keyFor(url) {
        try {
            var u = new URL(url || location.href, location.origin);
            return u.pathname + u.search;
        } catch (e) {
            return currentKey();
        }
    }

    function storageGet(k) {
        if (Object.prototype.hasOwnProperty.call(mem, k)) return mem[k];
        try {
            var raw = sessionStorage.getItem(PREFIX + k);
            if (raw === null) return null;
            var v = Number(raw);
            if (!isFinite(v) || v < 0) return null;
            mem[k] = v;
            return v;
        } catch (e) {
            return null;
        }
    }

    function storageSet(k, v) {
        if (!isFinite(v) || v < 0) v = 0;
        mem[k] = v;
        try { sessionStorage.setItem(PREFIX + k, String(Math.round(v))); }
        catch (e) {}
    }

    function captureMain() {
        var m = mainEl();
        if (m) return m.scrollTop || 0;
        return window.pageYOffset || 0;
    }

    function restoreMainPos(pos) {
        if (pos === null || pos === undefined || !isFinite(pos)) return;
        if (pos < 0) pos = 0;
        var m = mainEl();
        if (m) m.scrollTop = pos;
        else window.scrollTo(0, pos);
    }

    function saveCurrent() {
        if (!mainEl()) return;
        storageSet(currentKey(), captureMain());
    }

    function saveFor(url) {
        if (!mainEl()) return;
        storageSet(keyFor(url), captureMain());
    }

    function restoreFor(url, resetTop) {
        var v = storageGet(keyFor(url));
        if (v !== null) {
            restoreMainPos(v);
            return true;
        }
        if (resetTop) restoreMainPos(0);
        return false;
    }

    function restoreCurrent() {
        return restoreFor(location.href, false);
    }

    function rememberCurrent(url) {
        // Keep the URL -> scroll mapping coherent after history.replaceState.
        if (!mainEl()) return;
        var pos = captureMain();
        storageSet(keyFor(url), pos);
    }

    var initializing = false;

    function init() {
        if (initializing) return;
        initializing = true;
        try {
            if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
        } catch (e) {}

        // Restore once as soon as the document is ready, then confirm after
        // the load event if the user has not already scrolled away.
        restoreCurrent();
        window.addEventListener('load', function () {
            if ((captureMain() || 0) === 0) restoreCurrent();
        });
        window.addEventListener('pageshow', function (e) {
            if (e.persisted) restoreCurrent();
        });

        var m = mainEl();
        if (m) {
            m.addEventListener('scroll', saveCurrent, { passive: true });
        }
        window.addEventListener('scroll', saveCurrent, { passive: true });

        // Flush before every route change / form navigation.
        document.addEventListener('click', function (e) {
            var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
            if (!a) return;
            var href = a.getAttribute('href') || '';
            if (!href || href.charAt(0) === '#' || a.target === '_blank') return;
            saveCurrent();
            if (window.SidebarManager && window.SidebarManager.saveScroll) {
                window.SidebarManager.saveScroll();
            }
        }, true);
        document.addEventListener('submit', function () {
            saveCurrent();
            if (window.SidebarManager && window.SidebarManager.saveScroll) {
                window.SidebarManager.saveScroll();
            }
        }, true);
        window.addEventListener('pagehide', function () {
            saveCurrent();
            if (window.SidebarManager && window.SidebarManager.saveScroll) {
                window.SidebarManager.saveScroll();
            }
        });
        window.addEventListener('beforeunload', function () {
            saveCurrent();
            if (window.SidebarManager && window.SidebarManager.saveScroll) {
                window.SidebarManager.saveScroll();
            }
        });
        document.addEventListener('visibilitychange', function () {
            if (document.visibilityState === 'hidden') {
                saveCurrent();
                if (window.SidebarManager && window.SidebarManager.saveScroll) {
                    window.SidebarManager.saveScroll();
                }
            }
        });
    }

    window.ScrollRestorer = {
        captureMain: captureMain,
        restoreMainPos: restoreMainPos,
        saveCurrent: saveCurrent,
        restoreCurrent: restoreCurrent,
        saveFor: saveFor,
        restoreFor: restoreFor,
        rememberCurrent: rememberCurrent,
        keyFor: keyFor,
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
