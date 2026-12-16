/** A `<script>` element that confirming removes. */
export class ScriptElement {
  start_line!: number
  end_line!: number
  closed!: boolean
}

/** An upload waiting for the user to confirm the removal of its `<script>` elements. */
export class PendingUpload {
  id!: string
  file_name!: string
  expires_at!: Date
  replaces_document_id!: string | null
  scripts!: ScriptElement[]
  message!: string
}
