import { skipToken, useQuery } from '@tanstack/react-query'
import type { UploadDocumentForm } from '../../shared/api.ts'
import {
  path,
  request,
  type DocumentDetails,
  type DocumentSummary,
  type Passage,
  type PendingUpload,
  type RetriedDocuments,
} from '../api/client.ts'

/** What an upload, a Replace or a confirmed Pending Upload leads to. */
export type UploadOutcome =
  | { kind: 'created'; document: DocumentSummary }
  | { kind: 'held'; pendingUpload: PendingUpload }

export const DOCUMENTS_KEY = ['documents'] as const

/** How often the list is read again while a Document is in ingestion. */
export const POLL_INTERVAL_MS = 2000

export function isInIngestion(document: DocumentSummary): boolean {
  return document.status === 'pending' || document.status === 'processing'
}

function fileForm(file: File, { keep_both: keepBoth }: UploadDocumentForm = {}): FormData {
  const form = new FormData()
  form.append('file', file, file.name)
  if (keepBoth === true) {
    form.append('keep_both', 'true')
  }
  return form
}

/** 201 is the new Document; 202 is a Pending Upload whose scripts the user must confirm. */
function uploadOutcome({ data, status }: { data: unknown; status: number }): UploadOutcome {
  return status === 202
    ? { kind: 'held', pendingUpload: data as PendingUpload }
    : { kind: 'created', document: data as DocumentSummary }
}

export async function listDocuments(): Promise<DocumentSummary[]> {
  return (await request<DocumentSummary[]>('GET', '/api/documents')).data
}

export async function getDocument(documentId: string): Promise<DocumentDetails> {
  return (await request<DocumentDetails>('GET', path`/api/documents/${documentId}`)).data
}

export async function getPassage(documentId: string, chunkId: string): Promise<Passage> {
  return (await request<Passage>('GET', path`/api/documents/${documentId}/passages/${chunkId}`)).data
}

export async function uploadDocument(file: File, { keepBoth = false } = {}): Promise<UploadOutcome> {
  return uploadOutcome(await request('POST', '/api/documents', fileForm(file, { keep_both: keepBoth })))
}

export async function replaceDocument(documentId: string, file: File): Promise<UploadOutcome> {
  return uploadOutcome(await request('POST', path`/api/documents/${documentId}/replace`, fileForm(file)))
}

export async function confirmPendingUpload(pendingUploadId: string): Promise<DocumentSummary> {
  return (await request<DocumentSummary>('POST', path`/api/pending-uploads/${pendingUploadId}/confirm`)).data
}

export async function cancelPendingUpload(pendingUploadId: string): Promise<void> {
  await request('DELETE', path`/api/pending-uploads/${pendingUploadId}`)
}

export async function deleteDocument(documentId: string): Promise<void> {
  await request('DELETE', path`/api/documents/${documentId}`)
}

export async function retryDocument(documentId: string): Promise<DocumentSummary> {
  return (await request<DocumentSummary>('POST', path`/api/documents/${documentId}/retry`)).data
}

export async function retryFailedDocuments(): Promise<string[]> {
  return (await request<RetriedDocuments>('POST', '/api/documents/retry-failed')).data.document_ids
}

/** Every Document, read again every few seconds while one of them is in ingestion. */
export function useDocuments() {
  return useQuery({
    queryKey: DOCUMENTS_KEY,
    queryFn: listDocuments,
    refetchInterval: (query) => (query.state.data?.some(isInIngestion) === true ? POLL_INTERVAL_MS : false),
  })
}

/** A Document with the number of Answers citing it. */
export function useDocumentDetails(documentId: string) {
  return useQuery({
    queryKey: [...DOCUMENTS_KEY, documentId],
    queryFn: () => getDocument(documentId),
    // Always the current count: it is shown before a deletion.
    staleTime: 0,
    gcTime: 0,
  })
}

/** Where a cited Chunk lies in its Document's text; nothing to read without a Chunk. */
export function usePassage(documentId: string, chunkId: string | null) {
  return useQuery({
    queryKey: [...DOCUMENTS_KEY, documentId, 'passages', chunkId],
    queryFn: chunkId === null ? skipToken : () => getPassage(documentId, chunkId),
  })
}
