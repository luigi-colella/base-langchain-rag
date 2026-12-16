/**
 * The configuration, read from environment variables and validated at start
 * (`ConfigModule.forRoot({ validate })`). Every variable is documented in `.env.example`.
 */
import { plainToInstance, Transform } from 'class-transformer'
import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsPositive,
  IsString,
  Matches,
  Max,
  Min,
  validateSync,
  ValidateIf,
} from 'class-validator'
import { RATE_LIMIT_PATTERN } from './rate-limit.js'

const TRUE_VALUES = new Set(['true', '1', 'yes', 'on'])
const FALSE_VALUES = new Set(['false', '0', 'no', 'off'])

/**
 * Read `true`/`false` (and 1/0, yes/no, on/off) from the raw variable, not from the implicit
 * conversion (which reads any text as `true`); keep any other value for the validator to refuse.
 */
function toBoolean({ key, obj }: { key: string; obj: Record<string, unknown> }): unknown {
  const value = obj[key]
  const normalized = String(value).trim().toLowerCase()
  if (TRUE_VALUES.has(normalized)) {
    return true
  }
  return FALSE_VALUES.has(normalized) ? false : value
}

const RATE_LIMIT_MESSAGE = '$property must be a rate limit such as 30/minute'

export const DEFAULT_CHAT_MODEL = 'google-genai:gemini-3.5-flash-lite'

// Every variable has an explicit type: the implicit conversion reads it from the decorator metadata.
export class Environment {
  // The HTTP server.
  @IsString()
  @IsNotEmpty()
  API_HOST: string = '0.0.0.0'

  @IsInt()
  @Min(1)
  @Max(65535)
  API_PORT: number = 8000

  /** Express's `trust proxy`: the peers whose `X-Forwarded-For` gives the client address. */
  @IsString()
  @IsNotEmpty()
  TRUST_PROXY: string = 'loopback'

  @IsNumber()
  @IsPositive()
  READINESS_TIMEOUT_SECONDS: number = 2

  @Matches(RATE_LIMIT_PATTERN, { message: RATE_LIMIT_MESSAGE })
  RATE_LIMIT_API: string = '600/minute'

  @Matches(RATE_LIMIT_PATTERN, { message: RATE_LIMIT_MESSAGE })
  RATE_LIMIT_UPLOADS: string = '30/minute'

  // PostgreSQL.
  @IsString()
  @IsNotEmpty()
  POSTGRES_HOST: string = 'localhost'

  @IsInt()
  @Min(1)
  @Max(65535)
  POSTGRES_PORT: number = 5432

  @IsString()
  @IsNotEmpty()
  POSTGRES_DB: string = 'base_langchain_rag'

  @IsString()
  @IsNotEmpty()
  POSTGRES_USER: string = 'base_langchain_rag'

  @IsString()
  @IsNotEmpty()
  POSTGRES_PASSWORD!: string

  // Redis: the ingest queue and the Pending Uploads.
  @IsString()
  @IsNotEmpty()
  REDIS_HOST: string = 'localhost'

  @IsInt()
  @Min(1)
  @Max(65535)
  REDIS_PORT: number = 6379

  // Documents and ingestion.
  @IsNumber()
  @IsPositive()
  DOCUMENTS_STUCK_AFTER_SECONDS: number = 900

  @IsInt()
  @Min(1)
  INGEST_CONCURRENCY: number = 1

  @IsInt()
  @Min(1)
  INGEST_MAX_ATTEMPTS: number = 5

  @IsNumber()
  @IsPositive()
  INGEST_TIMEOUT_SECONDS: number = 300

  // AI models (docs/architecture.md#models).
  /** Required unless the fake models are on (FM-65). */
  @ValidateIf((environment: Environment) => !environment.FAKE_AI_MODELS)
  @IsNotEmpty({ message: 'GOOGLE_API_KEY is required unless FAKE_AI_MODELS is true' })
  GOOGLE_API_KEY?: string

  /** Deterministic fake models, for end-to-end tests only (docs/architecture.md#fake-models). */
  @Transform(toBoolean)
  @IsBoolean()
  FAKE_AI_MODELS: boolean = false

  /** `<provider>:<model>` for LangChain's `initChatModel`. */
  @IsString()
  @IsNotEmpty()
  CHAT_MODEL: string = DEFAULT_CHAT_MODEL

  @IsNumber()
  @Min(0)
  @Max(1)
  RETRIEVAL_MIN_SIMILARITY: number = 0.6

  @IsInt()
  @Min(1)
  @Max(20)
  RETRIEVAL_TOP_K: number = 6

  @Transform(toBoolean)
  @IsBoolean()
  LANGSMITH_TRACING: boolean = false
}

/**
 * Validate the environment: an empty variable counts as unset, so its default applies.
 * Return only the variables declared above; throw an error naming every invalid one.
 */
export function validateEnvironment(raw: Record<string, unknown>): Environment {
  const values = Object.fromEntries(Object.entries(raw).filter(([, value]) => value !== ''))
  const environment = plainToInstance(Environment, values, { enableImplicitConversion: true })
  const errors = validateSync(environment, { whitelist: true })
  if (errors.length > 0) {
    // Every variable is a flat value: each error has its constraints, none has children.
    const problems = errors.flatMap((error) => Object.values(error.constraints as Record<string, string>))
    throw new Error(`Invalid configuration: ${problems.join('; ')}`)
  }
  return environment
}
