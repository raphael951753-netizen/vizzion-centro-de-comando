// chrome-shim.js — Web runtime compatibility shim for Chrome Extension APIs
// Enables the Vizzion dashboard to run directly in web browsers (AI Studio preview)
// while remaining 100% compatible with Chrome Manifest V3 in extension mode.

(function() {
  if (typeof window === 'undefined') return;

  // If running inside a genuine Chrome Extension with an extension ID, do nothing.
  if (window.chrome && window.chrome.runtime && window.chrome.runtime.id) {
    return;
  }

  // Storage backed by browser localStorage
  const storageLocal = {
    async get(keys) {
      const res = {};
      let keyList = [];
      let defaults = {};

      if (Array.isArray(keys)) {
        keyList = keys;
      } else if (typeof keys === 'string') {
        keyList = [keys];
      } else if (keys && typeof keys === 'object') {
        keyList = Object.keys(keys);
        defaults = keys;
      }

      for (const k of keyList) {
        try {
          const raw = localStorage.getItem(k);
          if (raw !== null) {
            res[k] = JSON.parse(raw);
          } else if (defaults[k] !== undefined) {
            res[k] = defaults[k];
          }
        } catch (e) {
          res[k] = localStorage.getItem(k) ?? defaults[k];
        }
      }
      return res;
    },

    async set(items) {
      if (!items || typeof items !== 'object') return;
      for (const [k, v] of Object.entries(items)) {
        try {
          localStorage.setItem(k, JSON.stringify(v));
        } catch (e) {
          console.warn('[Vizzion Shim] localStorage set failed:', k, e);
        }
      }
    },

    async remove(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) {
        localStorage.removeItem(k);
      }
    },

    async clear() {
      localStorage.clear();
    }
  };

  const dummyEvent = {
    addListener: () => {},
    removeListener: () => {},
    hasListener: () => false
  };

  window.chrome = window.chrome || {};

  window.chrome.storage = window.chrome.storage || {};
  window.chrome.storage.local = window.chrome.storage.local || storageLocal;

  window.chrome.windows = window.chrome.windows || {
    async getCurrent() {
      return { id: 1, focused: true, width: window.innerWidth, height: window.innerHeight };
    }
  };

  window.chrome.tabs = window.chrome.tabs || {
    async query(queryInfo) {
      return [];
    },
    async create(createProperties) {
      if (createProperties?.url) {
        window.open(createProperties.url, '_blank');
      }
      return { id: Math.floor(Math.random() * 10000), url: createProperties?.url || '' };
    },
    async update(tabId, updateProperties) {
      return { id: tabId, ...updateProperties };
    },
    async sendMessage(tabId, message) {
      return { ok: false, error: 'Comando enviado em modo web (extensão Chrome não conectada)' };
    },
    onUpdated: dummyEvent
  };

  window.chrome.scripting = window.chrome.scripting || {
    async executeScript() {
      return [];
    }
  };

  window.chrome.permissions = window.chrome.permissions || {
    async request() {
      return true;
    },
    async contains() {
      return true;
    }
  };

  window.chrome.runtime = window.chrome.runtime || {
    lastError: null,
    sendMessage(message, callback) {
      if (typeof callback === 'function') {
        callback({ ok: false, error: 'Web environment' });
      }
    },
    onMessage: dummyEvent
  };

  console.log('[Vizzion] Web runtime compatibility shim loaded successfully.');
})();
