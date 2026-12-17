import { Logger } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import type { Keyv } from 'keyv'
import { describe, expect, it, vi } from 'vitest'
import { validateEnvironment } from '../../src/server/config/environment.js'
import { cacheOptions } from '../../src/server/infrastructure.js'

describe('cacheOptions', () => {
  it('logs an error of the Redis store instead of stopping the process', () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined)
    const config = new ConfigService(validateEnvironment({ POSTGRES_PASSWORD: 'secret', REDIS_PORT: '1', FAKE_AI_MODELS: 'true' }))
    const [store] = cacheOptions(config as never).stores as Keyv[]
    store?.emit('error', new Error('Socket closed unexpectedly'))
    expect(warn).toHaveBeenCalledWith('cache: Error: Socket closed unexpectedly')
    warn.mockRestore()
  })
})
