/**
 * The checks on the uploaded file that need no reading of its content
 * (docs/architecture.md#validation): a Markdown extension (FM-01), checked by multer before it
 * reads the file, then at most 5 MB (FM-02). The checks on the content (FM-03..05) are the
 * Library's.
 */
import { MaxFileSizeValidator, ParseFilePipe } from '@nestjs/common'
import type { MulterOptions } from '@nestjs/platform-express/multer/interfaces/multer-options.interface.js'
import { posix } from 'node:path'
import { Refusal, UploadRejection, uploadRejected } from '../common/api-error.js'

export const MAX_FILE_BYTES = 5 * 1024 * 1024

const MARKDOWN_EXTENSIONS = new Set(['.md', '.markdown'])

/** The file name sent by the browser, without any directory part. */
export function fileNameOf(name: string): string {
  return posix.basename(name.replaceAll('\\', '/'))
}

export function isMarkdownFileName(name: string): boolean {
  return MARKDOWN_EXTENSIONS.has(posix.extname(fileNameOf(name)).toLowerCase())
}

/**
 * Multer refuses a file that is not Markdown before reading it, so that this rule comes first,
 * and keeps at most this much of a file in memory; a larger one is refused as too large.
 */
export const MULTER_OPTIONS = {
  limits: { fileSize: MAX_FILE_BYTES + 1, files: 1 },
  fileFilter: (_request, file, accept) => {
    if (isMarkdownFileName(file.originalname)) {
      accept(null, true)
    } else {
      accept(uploadRejected('NOT_MARKDOWN'), false)
    }
  },
} satisfies MulterOptions

export const markdownFilePipe = new ParseFilePipe({
  // Accepts files smaller than `maxSize`: up to exactly 5 MB.
  validators: [new MaxFileSizeValidator({ maxSize: MAX_FILE_BYTES + 1, errorMessage: UploadRejection.TOO_LARGE })],
  // Otherwise no file was sent: `File is required`.
  exceptionFactory: (message) =>
    message === UploadRejection.TOO_LARGE ? uploadRejected('TOO_LARGE') : Refusal.invalidArgument(message),
})
