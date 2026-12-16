import { Transform } from 'class-transformer'
import { IsNotEmpty, IsString, MaxLength } from 'class-validator'

export const MAX_QUESTION_LENGTH = 2_000

function trimmed({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim() : value
}

/** A Question to answer in a Conversation; the first one creates the Conversation. */
export class QuestionRequest {
  /** At most 2,000 characters, without the surrounding whitespace (FM-53). */
  // The first failed constraint is the message: class-validator checks them bottom-up.
  @MaxLength(MAX_QUESTION_LENGTH, { message: 'A question can be at most 2,000 characters long.' })
  @IsString({ message: 'Write a question first.' })
  @IsNotEmpty({ message: 'Write a question first.' })
  @Transform(trimmed)
  question!: string
}

/** The Question is being answered: follow the Conversation's events. */
export class AcceptedQuestion {
  run_id!: string
  /** The id the Question will be stored with. */
  question_id!: string
  /** The id the Answer will be stored with, as in the `token` and `answer` events. */
  answer_id!: string
}
