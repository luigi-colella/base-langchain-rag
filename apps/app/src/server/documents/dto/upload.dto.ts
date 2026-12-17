import { Transform } from 'class-transformer'
import { IsBoolean, IsOptional } from 'class-validator'
import type { UploadDocumentForm as UploadFields } from '../../../shared/api.js'

/** Read a multipart form field (`true`/`false`) as a boolean; keep other values for the validator. */
function formBoolean({ value }: { value: unknown }): unknown {
  if (value === 'true') {
    return true
  }
  return value === 'false' ? false : value
}

/** The validated form fields of an upload; the file itself is read by `markdownFilePipe`. */
export class UploadDocumentForm implements UploadFields {
  @IsOptional()
  @Transform(formBoolean)
  @IsBoolean()
  keep_both?: boolean = false
}
