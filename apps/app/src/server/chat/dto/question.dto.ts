import { Transform } from 'class-transformer'
import { IsNotEmpty, IsString, MaxLength } from 'class-validator'
import type { QuestionRequest as QuestionBody } from '../../../shared/api.js'

export const MAX_QUESTION_LENGTH = 2_000

function trimmed({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim() : value
}

/** The validated body of a Question (FM-53). */
export class QuestionRequest implements QuestionBody {
  // The first failed constraint is the message: class-validator checks them bottom-up.
  @MaxLength(MAX_QUESTION_LENGTH, { message: 'A question can be at most 2,000 characters long.' })
  @IsString({ message: 'Write a question first.' })
  @IsNotEmpty({ message: 'Write a question first.' })
  @Transform(trimmed)
  question!: string
}
