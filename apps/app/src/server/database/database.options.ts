import type { ConfigService } from '@nestjs/config'
import type { TypeOrmModuleOptions } from '@nestjs/typeorm'
import type { Environment } from '../config/environment.js'
import { ENTITIES } from './entities/index.js'
import { InitialSchema1797379200000 } from './migrations/1797379200000-initial-schema.js'

export const MIGRATIONS = [InitialSchema1797379200000]

/** PostgreSQL with pgvector; pending migrations run when the app starts. */
export function databaseOptions(config: ConfigService<Environment, true>): TypeOrmModuleOptions {
  return {
    type: 'postgres',
    host: config.get('POSTGRES_HOST', { infer: true }),
    port: config.get('POSTGRES_PORT', { infer: true }),
    database: config.get('POSTGRES_DB', { infer: true }),
    username: config.get('POSTGRES_USER', { infer: true }),
    password: config.get('POSTGRES_PASSWORD', { infer: true }),
    entities: ENTITIES,
    migrations: MIGRATIONS,
    migrationsRun: true,
    synchronize: false,
  }
}
