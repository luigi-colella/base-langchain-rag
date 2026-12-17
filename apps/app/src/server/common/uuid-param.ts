import { Param, ParseUUIDPipe } from '@nestjs/common'
import type { PathParam } from '../../shared/api.js'
import { Refusal } from './api-error.js'

/** A path parameter that must be a UUID; anything else is refused with `invalid_argument`. */
export const UuidParam = (name: PathParam): ParameterDecorator =>
  Param(
    name,
    new ParseUUIDPipe({ exceptionFactory: () => Refusal.invalidArgument(`${name} must be a UUID`) }),
  )
