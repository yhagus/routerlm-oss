local time = redis.call('TIME')
local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
local heldLeaseMs = tonumber(ARGV[3])
local waiterLeaseMs = tonumber(ARGV[5])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now)
for _, lapsed in ipairs(redis.call('ZRANGEBYSCORE', KEYS[3], '-inf', now)) do
  redis.call('ZREM', KEYS[2], lapsed)
  redis.call('ZREM', KEYS[3], lapsed)
end
local place = redis.call('ZRANK', KEYS[2], ARGV[1])
local ahead = place or redis.call('ZCARD', KEYS[2])
if redis.call('ZCARD', KEYS[1]) + ahead < tonumber(ARGV[2]) then
  redis.call('ZADD', KEYS[1], now + heldLeaseMs, ARGV[1])
  redis.call('PEXPIRE', KEYS[1], heldLeaseMs)
  redis.call('ZREM', KEYS[2], ARGV[1])
  redis.call('ZREM', KEYS[3], ARGV[1])
  return 1
end
if ARGV[4] == '1' then
  if not place then
    redis.call('ZADD', KEYS[2], redis.call('INCR', KEYS[4]), ARGV[1])
  end
  redis.call('ZADD', KEYS[3], now + waiterLeaseMs, ARGV[1])
  redis.call('PEXPIRE', KEYS[2], waiterLeaseMs)
  redis.call('PEXPIRE', KEYS[3], waiterLeaseMs)
end
return 0
