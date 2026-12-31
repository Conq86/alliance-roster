-- pow.lua: helpers the POW 713 roster collector loads into the Last Z PC client's Lua state.
--
-- The Frida agent (agent.js) runs this chunk once on the game's own Lua thread. Everything here
-- is read-only towards the game except two things the collector asks for on purpose:
--   * __pow.request() sends one ordinary game request through SFSNetwork.SendMessage, the same
--     call the game's own screens make (for example the alliance member list).
--   * __pow.logOutbound(true) wraps SFSNetwork.SendMessage to record which requests the game's
--     own screens send, for discovery. __pow.logOutbound(false) puts the original back.
--
-- Every entry point returns plain Lua values; __pow.json() turns them into JSON text for the agent.

local P = rawget(_G, "__pow")
if type(P) ~= "table" then
  P = {}
  rawset(_G, "__pow", P)
end

P.version = 2
P.watch = P.watch or {}          -- reply command name -> true: replies worth forwarding
P.watchAll = P.watchAll or false -- discovery: forward every reply
P.outLog = P.outLog or {}
P.outLogLimit = 500
P.maxDepth = 14
P.bytes = P.bytes or {}          -- reply command name -> true: send its byte strings whole, as base64

local unpack = table.unpack or unpack
local mtype = math.type
local floor = math.floor
local huge = math.huge
local concat = table.concat
local sformat = string.format
local utf8len = utf8 and utf8.len

-- JSON ---------------------------------------------------------------------------------------

local escapes = {
  ['"'] = '\\"', ['\\'] = '\\\\', ['\b'] = '\\b', ['\f'] = '\\f',
  ['\n'] = '\\n', ['\r'] = '\\r', ['\t'] = '\\t',
}

local function encodeString(s)
  if utf8len and not utf8len(s) then
    -- Not valid UTF-8: replace high bytes so the agent can always read the text.
    s = (s:gsub("[\128-\255]", "?"))
  end
  -- %c is locale-sensitive on Windows and can match a byte inside valid UTF-8.
  local out = s:gsub('[\000-\031\127"\\]', function(c)
    return escapes[c] or sformat("\\u%04x", c:byte())
  end)
  return '"' .. out .. '"'
end

-- Base64, for byte strings (the map's packed point records). Arithmetic only, so it runs on any Lua.
local B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
local function base64(s)
  local out, n = {}, #s
  for i = 1, n, 3 do
    local a, b, c = s:byte(i, i + 2)
    local v = a * 65536 + (b or 0) * 256 + (c or 0)
    local k1, k2, k3, k4 = floor(v / 262144), floor(v / 4096) % 64, floor(v / 64) % 64, v % 64
    out[#out + 1] = B64:sub(k1 + 1, k1 + 1) .. B64:sub(k2 + 1, k2 + 1)
      .. (b and B64:sub(k3 + 1, k3 + 1) or "=") .. (c and B64:sub(k4 + 1, k4 + 1) or "=")
  end
  return concat(out)
end
P.base64 = base64

-- While a reply in P.bytes is encoded, a string that is not valid UTF-8 goes whole as {"$b64": "..."}
-- instead of having its high bytes replaced with "?". Other replies are encoded as before.
local bytesMode = false
local function isBytes(s)
  if utf8len then return not utf8len(s) end
  return s:find("[\128-\255]") ~= nil
end

local function encodeNumber(n)
  if mtype and mtype(n) == "integer" then return sformat("%d", n) end
  if n ~= n or n == huge or n == -huge then return "null" end
  if n == floor(n) and n > -9007199254740992 and n < 9007199254740992 then
    return sformat("%d", n)
  end
  return sformat("%.17g", n)
end

local encodeValue

local function isArray(t)
  local n = #t
  local count = 0
  for k in pairs(t) do
    if type(k) ~= "number" or k < 1 or k > n or k ~= floor(k) then return false end
    count = count + 1
  end
  return count == n, n
end

local function encodeTable(t, depth, seen)
  if seen[t] then return "null" end
  if depth > P.maxDepth then return "null" end
  seen[t] = true
  local parts = {}
  local array, n = isArray(t)
  if array and n > 0 then
    for i = 1, n do parts[i] = encodeValue(t[i], depth + 1, seen) end
    seen[t] = nil
    return "[" .. concat(parts, ",") .. "]"
  end
  local keys = {}
  for k in pairs(t) do
    local kt = type(k)
    if kt == "string" or kt == "number" then keys[#keys + 1] = k end
  end
  table.sort(keys, function(a, b) return tostring(a) < tostring(b) end)
  for i, k in ipairs(keys) do
    local key = type(k) == "number" and encodeNumber(k) or k
    parts[i] = encodeString(key) .. ":" .. encodeValue(t[k], depth + 1, seen)
  end
  seen[t] = nil
  return "{" .. concat(parts, ",") .. "}"
end

encodeValue = function(v, depth, seen)
  local vt = type(v)
  if vt == "string" then
    if bytesMode and isBytes(v) then return '{"$b64":"' .. base64(v) .. '"}' end
    return encodeString(v)
  end
  if vt == "number" then return encodeNumber(v) end
  if vt == "boolean" then return v and "true" or "false" end
  if vt == "table" then return encodeTable(v, depth, seen) end
  return "null" -- nil, functions, userdata (C# objects) and threads have no JSON form
end

function P.json(v)
  return encodeValue(v, 0, {})
end

-- Game access --------------------------------------------------------------------------------

local function net()
  local n = rawget(_G, "SFSNetwork")
  if n == nil then return nil, "SFSNetwork is not loaded yet" end
  local ok, send = pcall(function() return n.SendMessage end)
  if not ok or type(send) ~= "function" then return nil, "SFSNetwork.SendMessage is not available" end
  return n, send
end

local function define(name)
  local md = rawget(_G, "MsgDefines")
  if md == nil then return nil end
  local ok, v = pcall(function() return md[name] end)
  if ok then return v end
  return nil
end

-- Resolve a request spec {define = "AlRank"} or {cmd = "al.rank"} to the command string.
function P.resolve(spec)
  if type(spec.define) == "string" then
    local v = define(spec.define)
    if v ~= nil then return v end
    if type(spec.cmd) == "string" then return spec.cmd end
    return nil, "MsgDefines." .. spec.define .. " was not found"
  end
  if type(spec.cmd) == "string" then return spec.cmd end
  return nil, "request has neither define nor cmd"
end

function P.status()
  local n, err = net()
  local gm = rawget(_G, "GameMain")
  local handler = false
  if gm ~= nil then
    local ok, h = pcall(function() return gm.Protocal end)
    handler = ok and type(h) == "function"
  end
  return {
    version = P.version,
    lua = _VERSION,
    network = n ~= nil,
    networkError = err,
    msgDefines = rawget(_G, "MsgDefines") ~= nil,
    handler = handler,
    watching = P.watchAll and "all" or P.watch,
    outboundLogging = P._origSend ~= nil,
  }
end

-- Every request name the client knows (MsgDefines: name -> command string), for learning which
-- requests a screen uses. Reads the client's own table; sends nothing to the server.
function P.allDefines()
  local md, out = rawget(_G, "MsgDefines"), {}
  if type(md) ~= "table" then return out end
  for k, v in pairs(md) do
    if type(k) == "string" and (type(v) == "string" or type(v) == "number") then out[k] = v end
  end
  return out
end

function P.defines(names)
  local out = {}
  for _, name in ipairs(names) do out[name] = define(name) end
  return out
end

-- Send one request. spec = {define = "AlRank" | cmd = "al.rank", args = {...}}.
-- The resolved command is added to the watch list so its reply is forwarded.
function P.request(spec)
  local n, send = net()
  if n == nil then return { ok = false, error = send } end
  local cmd, rerr = P.resolve(spec)
  if cmd == nil then return { ok = false, error = rerr } end
  P.watch[cmd] = true
  for _, extra in ipairs(spec.replies or {}) do P.watch[extra] = true end
  if spec.bytes then
    P.bytes[cmd] = true
    for _, extra in ipairs(spec.replies or {}) do P.bytes[extra] = true end
  end
  local args = spec.args or {}
  local ok, err = pcall(send, cmd, unpack(args, 1, #args))
  if not ok then return { ok = false, cmd = cmd, error = tostring(err) } end
  return { ok = true, cmd = cmd }
end

-- Replies whose byte strings should go whole, as base64 (see bytesMode). Sends nothing.
function P.setBytes(names)
  P.bytes = {}
  for _, name in ipairs(names or {}) do P.bytes[name] = true end
  return { ok = true }
end

function P.setWatch(names, all)
  P.watch = {}
  for _, name in ipairs(names or {}) do P.watch[name] = true end
  P.watchAll = all and true or false
  return { ok = true }
end

-- Called by the agent with the game's own reply handler arguments (command name, payload),
-- just before the game handles the reply. Returns JSON text for watched replies, else nil.
function P.capture(cmd, data)
  if type(cmd) ~= "string" then return nil end
  if not (P.watchAll or P.watch[cmd]) then return nil end
  bytesMode = P.bytes[cmd] == true
  local ok, body = pcall(encodeValue, data, 0, {})
  bytesMode = false
  if not ok then
    return '{"cmd":' .. encodeString(cmd) .. ',"error":' .. encodeString(tostring(body)) .. '}'
  end
  return '{"cmd":' .. encodeString(cmd) .. ',"data":' .. body .. '}'
end

-- Discovery: record which requests the game's own screens send.
function P.logOutbound(on)
  local n, send = net()
  if n == nil then return { ok = false, error = send } end
  if on then
    if P._origSend == nil then
      local orig = send
      P._origSend = orig
      n.SendMessage = function(cmd, ...)
        local count = select("#", ...)
        local args = { ... }
        pcall(function()
          if #P.outLog < P.outLogLimit then
            local copy = {}
            for i = 1, count do copy[i] = args[i] end
            P.outLog[#P.outLog + 1] = { cmd = cmd, args = copy, argc = count, at = os.time() }
          end
        end)
        return orig(cmd, ...)
      end
    end
    return { ok = true, logging = true }
  end
  if P._origSend ~= nil then
    n.SendMessage = P._origSend
    P._origSend = nil
  end
  return { ok = true, logging = false }
end

-- Read-only, sends nothing: the logged-in account's own alliance ID, from the client's memory.
-- Alliance tech (science.data.refresh) has no alliance argument and always answers for this
-- alliance, so the collector checks it before and after asking.
function P.ownAlliance()
  local ok, id = pcall(function()
    local player = LuaEntry.Player
    if type(player.GetAllianceUid) == "function" then return player:GetAllianceUid() end
    return player.allianceId
  end)
  if ok and (type(id) == "string" or id == nil) then return { ok = true, id = id or "" } end
  return { ok = false, error = tostring(id) }
end

-- Read-only, sends nothing: the logged-in player's own ID, from the client's memory. The field
-- name differs between client builds, so a few known spellings are tried; "" when none is found.
function P.ownAccount()
  local ok, uid = pcall(function()
    local player = LuaEntry.Player
    for _, getter in ipairs({ "GetUid", "GetUID", "GetPlayerUid", "GetUserId" }) do
      if type(player[getter]) == "function" then
        local v = player[getter](player)
        if v ~= nil and v ~= "" and v ~= 0 then return v end
      end
    end
    for _, key in ipairs({ "uid", "playerUid", "userId" }) do
      local v = player[key]
      if v ~= nil and v ~= "" and v ~= 0 and type(v) ~= "table" and type(v) ~= "function" then return v end
    end
    return ""
  end)
  if ok then return { ok = true, uid = tostring(uid or "") } end
  return { ok = false, error = tostring(uid) }
end

-- Read-only, sends nothing: the alliance tech table shipped with the client (LuaDatatable.alScienceTab),
-- with each node's name and effect in the client's language. Columns come from the table's own index.
function P.allianceTechTable()
  local t = package.loaded["LuaDatatable.alScienceTab"]
  if type(t) ~= "table" then
    local ok, loaded = pcall(require, "LuaDatatable.alScienceTab")
    t = ok and loaded or nil
  end
  if type(t) ~= "table" or type(t.index) ~= "table" or type(t.data) ~= "table" then
    return { ok = false, error = "the alliance tech table (alScienceTab) is not loaded" }
  end
  local cols = {}
  for name, spec in pairs(t.index) do
    if type(spec) == "table" and type(spec[1]) == "number" then cols[spec[1]] = name end
  end
  local function text(id)
    local ok, s = pcall(function() return Localization:GetString(tostring(id)) end)
    if ok and type(s) == "string" and s ~= "" then return s end
    return nil
  end
  local rows = {}
  for _, raw in pairs(t.data) do
    local row = {}
    for i, v in ipairs(raw) do
      local name = cols[i]
      if name then row[name] = v end
    end
    row.nameText = text(row.name)
    row.effectText = text(row.description)
    rows[#rows + 1] = row
  end
  return { ok = true, rows = rows }
end

function P.drainOutbound()
  local log = P.outLog
  P.outLog = {}
  return log
end

return P.json({ ok = true, version = P.version, lua = _VERSION })
