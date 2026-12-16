import { ApiProperty } from '@nestjs/swagger'
import { Transform } from 'class-transformer'
import { IsBoolean, IsOptional } from 'class-validator'

/** Read a multipart form field (`true`/`false`) as a boolean; keep other values for the validator. */
function formBoolean({ value }: { value: unknown }): unknown {
  if (value === 'true') {
    return true
  }
  return value === 'false' ? false : value
}

/** A Markdown file of at most 5 MB. */
export class ReplaceDocumentForm {
  @ApiProperty({ type: 'string', format: 'binary', description: 'A Markdown file of at most 5 MB' })
  file!: unknown
}

export class UploadDocumentForm extends ReplaceDocumentForm {
  /**
   * Keep the new file next to an existing Document with the same name, instead of being refused
   * with `name_conflict`.
   */
  @IsOptional()
  @Transform(formBoolean)
  @IsBoolean()
  keep_both?: boolean = false
}
