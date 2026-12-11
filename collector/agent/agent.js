'use strict';
// agent.js: Frida agent for the POW 713 roster collector.
//
// It runs inside the official Last Z PC client (Survival.exe), which runs its game logic in
// Lua through xLua (xlua.dll). The agent does three small jobs:
//   1. Runs Lua snippets the collector sends, on the game's own Lua thread. It does this from a
//      hook on lua_pcallk, which the game calls many times a second on that thread.
//   2. Watches calls into the game's reply handler (GameMain.Protocal by default). When the
//      handler is about to receive a reply the collector asked to watch, it passes the payload
//      to __pow.capture (pow.lua), which returns JSON, and forwards that to the collector.
//   3. Reports its state through rpc stats().
// All game logic and data handling lives in pow.lua and the Python collector. This file only
// moves strings in and out. It never changes the game's stack: every path restores the top.

const LUA_OK = 0;
const LUA_TNIL = 0;
const LUA_TSTRING = 4;
const LUA_TFUNCTION = 6;
// LUA_REGISTRYINDEX for Lua 5.3/5.4 built with the default LUAI_MAXSTACK, used only when the
// module has no xlua_get_registry_index export.
const DEFAULT_REGISTRY_INDEX = -1001000;
const HANDLER_RECHECK_MS = 5000;

const REQUIRED = {
  lua_gettop: ['int', ['pointer']],
  lua_settop: ['void', ['pointer', 'int']],
  lua_type: ['int', ['pointer', 'int']],
  lua_topointer: ['pointer', ['pointer', 'int']],
  lua_tolstring: ['pointer', ['pointer', 'int', 'pointer']],
  lua_pushvalue: ['void', ['pointer', 'int']],
  lua_checkstack: ['int', ['pointer', 'int']],
  lua_rawgeti: ['int', ['pointer', 'int', 'int64']],
  lua_pcallk: ['int', ['pointer', 'int', 'int', 'int', 'pointer', 'pointer']],
  luaL_loadstring: ['int', ['pointer', 'pointer']],
};
const OPTIONAL = {
  xlua_get_registry_index: ['int', []],
  luaL_ref: ['int', ['pointer', 'int']],
  luaL_unref: ['void', ['pointer', 'int', 'int']],
};

let api = null;
let registry = DEFAULT_REGISTRY_INDEX;
let hook = null;
let handlerPath = 'GameMain.Protocal';
let handlerPtr = null;
let handlerCheckedAt = 0;
let captureRef = null; // registry reference to __pow.capture, once bootstrapped
let bootstrapped = false;
let busy = false;
const jobs = [];
const lenBox = Memory.alloc(8);
const stats = { pcalls: 0, handlerCalls: 0, captured: 0, jobsRun: 0, errors: 0, handlerChanges: 0 };

function loadApi(moduleName) {
  const mod = Process.getModuleByName(moduleName);
  const out = { module: mod.name, base: mod.base.toString() };
  const missing = [];
  function find(name) {
    // Module instances have findExportByName on current Frida; older releases only had the static form.
    if (typeof mod.findExportByName === 'function') return mod.findExportByName(name);
    return Module.findExportByName(mod.name, name);
  }
  function bind(name, sig, required) {
    const address = find(name);
    if (address === null) {
      if (required) missing.push(name);
      return;
    }
    out[name] = new NativeFunction(address, sig[0], sig[1]);
  }
  Object.keys(REQUIRED).forEach(function (name) { bind(name, REQUIRED[name], true); });
  Object.keys(OPTIONAL).forEach(function (name) { bind(name, OPTIONAL[name], false); });
  if (missing.length) throw new Error(moduleName + ' is missing exports: ' + missing.join(', '));
  return out;
}

function readString(L, index) {
  const p = api.lua_tolstring(L, index, lenBox);
  if (p.isNull()) return null;
  const len = lenBox.readU64().toNumber();
  return p.readUtf8String(len);
}

function topError(L, fallback) {
  if (api.lua_type(L, -1) === LUA_TSTRING) return readString(L, -1);
  return fallback;
}

// Compile and run `code` with no arguments, leaving its single result on the stack.
// Returns null on success or an error message. The caller restores the stack top.
function runChunk(L, code) {
  if (!api.lua_checkstack(L, 8)) return 'Lua stack is full';
  const source = Memory.allocUtf8String(code);
  let rc = api.luaL_loadstring(L, source);
  if (rc !== LUA_OK) return topError(L, 'could not compile snippet (code ' + rc + ')');
  rc = api.lua_pcallk(L, 0, 1, 0, NULL, NULL);
  if (rc !== LUA_OK) return topError(L, 'snippet failed (code ' + rc + ')');
  return null;
}

function resolveHandler(L) {
  const top = api.lua_gettop(L);
  try {
    const err = runChunk(L, 'return ' + handlerPath);
    if (err !== null) return { ok: false, error: err };
    if (api.lua_type(L, -1) !== LUA_TFUNCTION) {
      handlerPtr = null;
      return { ok: false, error: handlerPath + ' is not a function yet' };
    }
    const p = api.lua_topointer(L, -1);
    if (handlerPtr !== null && !handlerPtr.equals(p)) stats.handlerChanges++;
    handlerPtr = p;
    return { ok: true, pointer: p.toString() };
  } finally {
    api.lua_settop(L, top);
    handlerCheckedAt = Date.now();
  }
}

function refCapture(L) {
  if (!api.luaL_ref) return { ok: true, mode: 'lookup' };
  const top = api.lua_gettop(L);
  try {
    const err = runChunk(L, 'return __pow.capture');
    if (err !== null) return { ok: false, error: err };
    if (api.lua_type(L, -1) !== LUA_TFUNCTION) return { ok: false, error: '__pow.capture is missing' };
    if (captureRef !== null && api.luaL_unref) api.luaL_unref(L, registry, captureRef);
    captureRef = api.luaL_ref(L, registry); // pops the function
    return { ok: true, mode: 'ref' };
  } finally {
    api.lua_settop(L, top);
  }
}

function pushCapture(L) {
  if (captureRef !== null) {
    api.lua_rawgeti(L, registry, captureRef);
    return api.lua_type(L, -1) === LUA_TFUNCTION;
  }
  return runChunk(L, 'return __pow.capture') === null && api.lua_type(L, -1) === LUA_TFUNCTION;
}

function runJob(L, job) {
  stats.jobsRun++;
  const top = api.lua_gettop(L);
  const result = { type: 'job', id: job.id, kind: job.kind };
  try {
    if (job.kind === 'resolve') {
      const r = resolveHandler(L);
      result.ok = r.ok; result.value = JSON.stringify(r); if (!r.ok) result.error = r.error;
      return result;
    }
    const err = runChunk(L, job.code);
    if (err !== null) { result.ok = false; result.error = err; return result; }
    if (api.lua_type(L, -1) !== LUA_TSTRING) {
      result.ok = false; result.error = 'snippet did not return text'; return result;
    }
    result.ok = true;
    result.value = readString(L, -1);
    api.lua_settop(L, top);
    if (job.kind === 'bootstrap') {
      bootstrapped = true;
      result.capture = refCapture(L);
      result.handler = resolveHandler(L);
    }
    return result;
  } finally {
    api.lua_settop(L, top);
  }
}

function maybeCapture(L) {
  const top = api.lua_gettop(L);
  if (top < 3) return;
  if (!api.lua_topointer(L, top - 2).equals(handlerPtr)) return;
  stats.handlerCalls++;
  if (api.lua_type(L, top - 1) !== LUA_TSTRING) return;
  try {
    if (!api.lua_checkstack(L, 8)) return;
    if (!pushCapture(L)) return;
    api.lua_pushvalue(L, top - 1);
    api.lua_pushvalue(L, top);
    const rc = api.lua_pcallk(L, 2, 1, 0, NULL, NULL);
    if (rc !== LUA_OK) {
      stats.errors++;
      send({ type: 'error', where: 'capture', message: topError(L, 'capture failed (code ' + rc + ')') });
      return;
    }
    if (api.lua_type(L, -1) === LUA_TSTRING) {
      stats.captured++;
      send({ type: 'reply', at: Date.now(), body: readString(L, -1) });
    }
  } finally {
    api.lua_settop(L, top);
  }
}

function onPcall(args) {
  if (busy) return;
  busy = true;
  const L = args[0];
  try {
    stats.pcalls++;
    while (jobs.length) {
      const job = jobs.shift();
      let result;
      try { result = runJob(L, job); } catch (e) {
        stats.errors++;
        result = { type: 'job', id: job.id, kind: job.kind, ok: false, error: String(e) };
      }
      send(result);
    }
    if (bootstrapped && Date.now() - handlerCheckedAt > HANDLER_RECHECK_MS) resolveHandler(L);
    if (handlerPtr !== null && args[1].toInt32() === 2) maybeCapture(L);
  } catch (e) {
    stats.errors++;
    send({ type: 'error', where: 'hook', message: String(e && e.stack || e) });
  } finally {
    busy = false;
  }
}

rpc.exports = {
  init: function (opts) {
    opts = opts || {};
    if (hook !== null) return { ok: true, already: true };
    if (opts.handler) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/.test(opts.handler)) {
        throw new Error('handler must be a dotted Lua name');
      }
      handlerPath = opts.handler;
    }
    api = loadApi(opts.module || 'xlua.dll');
    registry = api.xlua_get_registry_index ? api.xlua_get_registry_index() : DEFAULT_REGISTRY_INDEX;
    hook = Interceptor.attach(api.lua_pcallk, { onEnter: onPcall });
    return { ok: true, module: api.module, registry: registry, optional: Object.keys(OPTIONAL).filter(function (n) { return !!api[n]; }) };
  },
  submit: function (job) {
    if (hook === null) throw new Error('call init first');
    if (!job || typeof job.id !== 'string') throw new Error('job needs an id');
    if (['eval', 'bootstrap', 'resolve'].indexOf(job.kind) < 0) throw new Error('unknown job kind');
    if (job.kind !== 'resolve' && typeof job.code !== 'string') throw new Error('job needs code');
    jobs.push({ id: job.id, kind: job.kind, code: job.code });
    return jobs.length;
  },
  stats: function () {
    return Object.assign({ queued: jobs.length, bootstrapped: bootstrapped, handler: handlerPtr ? handlerPtr.toString() : null, handlerPath: handlerPath }, stats);
  },
  dispose: function () {
    if (hook !== null) { hook.detach(); hook = null; }
    Interceptor.flush();
    jobs.length = 0;
    bootstrapped = false;
    handlerPtr = null;
    return true;
  },
};
