/** The body of every refusal: a machine-readable `code` and a message for the user. */

/** The Document that caused a refusal. */
export class ExistingDocument {
  id!: string
  title!: string
  uploaded_at!: Date
}

/** Why a request was refused. */
export class ErrorBody {
  code!: string
  message!: string
  /** The other Document, for `duplicate` and `name_conflict`. */
  document?: ExistingDocument | null
}
