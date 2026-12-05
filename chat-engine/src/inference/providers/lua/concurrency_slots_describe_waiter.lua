local time = redis.call('TIME')
local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
local waiterLeaseMs = tonumber(ARGV[3])
for _, lapsed in ipairs(redis.call('ZRANGEBYSCORE', KEYS[2], '-inf', now)) do
  redis.call('HDEL', KEYS[1], lapsed)
  redis.call('ZREM', KEYS[2], lapsed)
end
redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])
redis.call('ZADD', KEYS[2], now + waiterLeaseMs, ARGV[1])
redis.call('PEXPIRE', KEYS[1], waiterLeaseMs)
redis.call('PEXPIRE', KEYS[2], waiterLeaseMs)
return 0
