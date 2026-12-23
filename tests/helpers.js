const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadShared(chromeMock) {
  const filename = path.join(__dirname, "..", "shared.js");
  const context = {
    chrome: chromeMock,
    console,
    module: { exports: {} },
    exports: {},
    Date
  };
  context.exports = context.module.exports;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(filename, "utf8"), context, { filename });
  return context.module.exports;
}

function mockChrome(initial = {}) {
  const store = { ...initial };
  const writes = [];
  const chrome = {
    storage: {
      sync: {
        async get(keys) {
          if (keys == null) return { ...store };
          const list = Array.isArray(keys) ? keys : [keys];
          const out = {};
          for (const key of list) if (Object.prototype.hasOwnProperty.call(store, key)) out[key] = store[key];
          return out;
        },
        async set(items) {
          writes.push({ type: "set", keys: Object.keys(items).sort(), items: { ...items } });
          Object.assign(store, items);
        },
        async remove(keys) {
          const list = Array.isArray(keys) ? keys : [keys];
          writes.push({ type: "remove", keys: [...list].sort() });
          for (const key of list) delete store[key];
        }
      }
    }
  };
  return { chrome, store, writes };
}

module.exports = { loadShared, mockChrome };
