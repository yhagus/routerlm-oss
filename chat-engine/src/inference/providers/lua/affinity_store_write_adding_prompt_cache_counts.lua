local stored = cjson.decode(ARGV[1])
local totals = cjson.null
local previous = redis.call('GET', KEYS[1])
if previous then
  local isDecoded, previousStored = pcall(cjson.decode, previous)
  if isDecoded and type(previousStored) == 'table' and type(previousStored.promptCache) == 'table' then
    totals = previousStored.promptCache
  end
end
local inputTokens = tonumber(ARGV[3])
if inputTokens then
  local cacheReadTokens = tonumber(ARGV[4])
  if totals == cjson.null then
    totals = { inputTokens = 0, cacheReadTokens = 0, isBroken = false }
  end
  if cacheReadTokens == 0 and totals.cacheReadTokens > 0 then
    totals.isBroken = true
  elseif cacheReadTokens and cacheReadTokens > 0 then
    totals.isBroken = false
  end
  totals.inputTokens = totals.inputTokens + inputTokens
  totals.cacheReadTokens = totals.cacheReadTokens + (cacheReadTokens or 0)
end
stored.promptCache = totals
redis.call('SET', KEYS[1], cjson.encode(stored), 'PX', ARGV[2])
