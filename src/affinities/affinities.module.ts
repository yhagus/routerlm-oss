import { Module } from '@nestjs/common';
import { RedisModule } from '@/redis/redis.module';
import { AffinitiesController } from './affinities.controller';
import { StoredAffinities } from './providers/stored-affinities';
import { QueryHandlers } from './queries/handlers';

@Module({
  imports: [RedisModule],
  controllers: [AffinitiesController],
  providers: [StoredAffinities, ...QueryHandlers],
})
export class AffinitiesModule {}
