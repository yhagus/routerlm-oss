local blockedFor = redis.call('PTTL', KEYS[2])
if blockedFor > 0 then
  return {tonumber(ARGV[2]) + 1, redis.call('PTTL', KEYS[1]), blockedFor}
end
local hits = redis.call('INCR', KEYS[1])
if hits == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local windowLeft = redis.call('PTTL', KEYS[1])
if hits > tonumber(ARGV[2]) then
  if tonumber(ARGV[3]) > 0 then
    redis.call('SET', KEYS[2], 1, 'PX', ARGV[3])
    blockedFor = tonumber(ARGV[3])
  else
    blockedFor = windowLeft
  end
end
return {hits, windowLeft, blockedFor}
