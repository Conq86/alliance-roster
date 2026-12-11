-- The stand-in game's Lua side: just enough of SFSNetwork, MsgDefines and GameMain.
local AID = "6e999ab705b6409b81d480b0b27c7718"
local queue = {}
handled = 0

MsgDefines = { AlRank = "al.rank", AllianceRankLimit = "alliance.rank.limit" }

local members = {
  { uid = "1703227458000713", name = "RuthlessX", power = 250000000, rank = 5, offLineTime = 1765400000000 },
  { uid = "1703200000000712", name = "仈仟", power = 90000000, rank = 3, serverId = 712 },
  { uid = 1703200000000713, name = "Conq86", power = 120000000, rank = 4 },
}

SFSNetwork = {}
function SFSNetwork.SendMessage(cmd, arg)
  if cmd == "al.rank" then
    queue[#queue + 1] = { cmd, { allianceId = arg, list = members } }
  elseif cmd == "alliance.rank.limit" then
    queue[#queue + 1] = { cmd, { list = { { uid = "x", abbr = "ZZZ" }, { uid = AID, abbr = "P0W", alliancename = "iCe", curMember = 3, fightpower = 460000000 } } } }
  elseif cmd == "get.new.user.info" then
    queue[#queue + 1] = { cmd, { uid = arg, allianceId = AID, armyPower = 7, tankPower = 9, baseLevel = 30, serverId = 713 } }
  else
    queue[#queue + 1] = { "unknown.cmd", { cmd = cmd } }
  end
end

GameMain = {}
function GameMain.Protocal(cmd, data) handled = handled + 1 end

function GameTick() local x = 0 for i = 1, 10 do x = x + i end return x end

function NextReply()
  local item = table.remove(queue, 1)
  if item then return item[1], item[2] end
end
