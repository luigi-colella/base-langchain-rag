/**
 * The checks on the uploaded file that need no reading of its content
 * (docs/architecture.md#validation): a Markdown extension (FM-01), then at most 5 MB (FM-02).
 * The checks on the content (FM-03..05) are the Library's.
 */
import { FileValidator, MaxFileSizeValidator, ParseFilePipe } from '@nestjs/common'
import { posix } from 'node:path'
import { ApiError, Refusal, type UploadRejectionName, UploadRejection, uploadRejected } from '../common/api-error.js'

export const MAX_FILE_BYTES = 5 * 1024 * 1024

const MARKDOWN_EXTENSIONS = new Set(['.md', '.markdown'])

/** The file name sent by the browser, without any directory part. */
export function fileNameOf(name: string): string {
  return posix.basename(name.replaceAll('\\', '/'))
}

type UploadedFile = Express.Multer.File

export class MarkdownExtensionValidator extends FileValidator<Record<string, never>, UploadedFile> {
  constructor() {
    super({})
  }

  /** `ParseFilePipe` calls it with the one uploaded file. */
  isValid(file: UploadedFile): boolean {
    return MARKDOWN_EXTENSIONS.has(posix.extname(fileNameOf(file.originalname)).toLowerCase())
  }

  buildErrorMessage(): string {
    return UploadRejection.NOT_MARKDOWN
  }
}

const REJECTION_BY_MESSAGE = new Map<string, UploadRejectionName>([
  [UploadRejection.NOT_MARKDOWN, 'NOT_MARKDOWN'],
  [UploadRejection.TOO_LARGE, 'TOO_LARGE'],
])

function fileRefusal(message: string): ApiError {
  const rejection = REJECTION_BY_MESSAGE.get(message)
  // Otherwise no file was sent: `File is required`.
  return rejection === undefined ? Refusal.invalidArgument(message) : uploadRejected(rejection)
}

/** Multer keeps at most this much of a file in memory; a larger one is refused as too large. */
export const MULTER_OPTIONS = { limits: { fileSize: MAX_FILE_BYTES + 1, files: 1 } }

export const markdownFilePipe = new ParseFilePipe({
  validators: [
    new MarkdownExtensionValidator(),
    // Accepts files smaller than `maxSize`: up to exactly 5 MB.
    new MaxFileSizeValidator({ maxSize: MAX_FILE_BYTES + 1, errorMessage: UploadRejection.TOO_LARGE }),
  ],
  exceptionFactory: fileRefusal,
})
