/**
 * An in-memory stand-in for TypeORM's `DataSource`, with the repository methods the Library and
 * the ingestion use: rows by entity, equality, `In` and `Not` conditions, ordering, unique
 * Fingerprints, the foreign key from Citations to Documents, and transactions rolled back on error.
 * The real queries run against PostgreSQL in `test/integration`.
 */
import { defined } from '../../../src/server/common/defined.js'
import { FindOperator, QueryFailedError, type DataSource } from 'typeorm'
import { ChunkEntity } from '../../../src/server/database/entities/chunk.entity.js'
import { CitationEntity } from '../../../src/server/database/entities/citation.entity.js'
import { DocumentEntity } from '../../../src/server/database/entities/document.entity.js'

type Row = Record<string, unknown>
type Where = Record<string, unknown>
type Entity = abstract new () => object

interface FindOptions {
  where?: Where
  order?: Record<string, 'ASC' | 'DESC'>
  select?: Record<string, boolean>
}

/** A failure to inject: the operation and entity it applies to, and the error thrown. */
export interface InjectedFailure {
  operation: 'find' | 'insert' | 'update' | 'delete' | 'transaction'
  entity?: Entity
  error: Error
  /** Fail this many times, then work again; every time when not set. */
  times?: number
}

function matches(value: unknown, condition: unknown): boolean {
  if (condition instanceof FindOperator) {
    const operator = condition as FindOperator<unknown>
    if (operator.type === 'in') {
      return (operator.value as unknown[]).includes(value)
    }
    // `Not`
    return !matches(value, operator.value)
  }
  return value === condition
}

function matchesWhere(row: Row, where: Where = {}): boolean {
  return Object.entries(where).every(([key, condition]) => matches(row[key], condition))
}

function compare(first: unknown, second: unknown): number {
  const left = first instanceof Date ? first.getTime() : (first as number | string)
  const right = second instanceof Date ? second.getTime() : (second as number | string)
  if (left === right) {
    return 0
  }
  return left < right ? -1 : 1
}

export function uniqueViolation(): QueryFailedError {
  return new QueryFailedError('INSERT', [], Object.assign(new Error('duplicate key value'), { code: '23505' }))
}

export class FakeDatabase {
  readonly tables = new Map<Entity, Row[]>([
    [DocumentEntity, []],
    [ChunkEntity, []],
    [CitationEntity, []],
  ])

  readonly failures: InjectedFailure[] = []

  /** Called before every repository operation: lets a test interleave two requests. */
  beforeOperation: (operation: string, entity: Entity) => Promise<void> = () => Promise.resolve()

  rows<T extends object>(entity: abstract new () => T): T[] {
    return (this.tables.get(entity) ?? []) as T[]
  }

  fail(failure: InjectedFailure): void {
    this.failures.push(failure)
  }

  private check(operation: InjectedFailure['operation'], entity?: Entity): void {
    const failure = this.failures.find(
      (candidate) => candidate.operation === operation && (candidate.entity === undefined || candidate.entity === entity),
    )
    if (failure === undefined) {
      return
    }
    if (failure.times !== undefined) {
      failure.times -= 1
      if (failure.times === 0) {
        this.failures.splice(this.failures.indexOf(failure), 1)
      }
    }
    throw failure.error
  }

  /** The repository of `entity`; its writes are undone if `undo` is given and the transaction fails. */
  repository(entity: Entity, undo?: (() => void)[]) {
    const table = defined(this.tables.get(entity))
    const record = (step: () => void): void => {
      undo?.push(step)
    }
    const find = async (options: FindOptions = {}): Promise<Row[]> => {
      await this.beforeOperation('find', entity)
      this.check('find', entity)
      const found = table.filter((row) => matchesWhere(row, options.where)).map((row) => ({ ...row }))
      const order = Object.entries(options.order ?? {})
      return found.sort((first, second) => {
        for (const [key, direction] of order) {
          const result = compare(first[key], second[key])
          if (result !== 0) {
            return direction === 'ASC' ? result : -result
          }
        }
        return 0
      })
    }
    return {
      find,
      findOne: async (options: FindOptions) => (await find(options))[0] ?? null,
      findOneBy: async (where: Where) => (await find({ where }))[0] ?? null,
      insert: async (values: Row | Row[]) => {
        await this.beforeOperation('insert', entity)
        this.check('insert', entity)
        const rows = Array.isArray(values) ? values : [values]
        for (const row of rows) {
          const taken =
            table.some((existing) => existing.id === row.id) ||
            (entity === DocumentEntity && table.some((existing) => existing.fingerprint === row.fingerprint))
          if (taken) {
            throw uniqueViolation()
          }
        }
        const added = rows.map((row) => ({ ...row }))
        table.push(...added)
        record(() => {
          for (const row of added) {
            table.splice(table.indexOf(row), 1)
          }
        })
        return { identifiers: added.map((row) => ({ id: row.id })) }
      },
      update: async (where: Where, values: Row) => {
        await this.beforeOperation('update', entity)
        this.check('update', entity)
        const updated = table.filter((row) => matchesWhere(row, where))
        for (const row of updated) {
          const before = { ...row }
          Object.assign(row, values)
          record(() => Object.assign(row, before))
        }
        return { affected: updated.length }
      },
      delete: async (where: Where) => {
        await this.beforeOperation('delete', entity)
        this.check('delete', entity)
        const deleted = table.filter((row) => matchesWhere(row, where))
        if (entity === DocumentEntity) {
          const cited = new Set(this.rows(CitationEntity).map((citation) => citation.document_id))
          if (deleted.some((row) => cited.has(row.id as string))) {
            throw new QueryFailedError('DELETE', [], new Error('violates foreign key constraint'))
          }
          // ON DELETE CASCADE of the Chunks.
          const ids = new Set(deleted.map((row) => row.id))
          const chunks = defined(this.tables.get(ChunkEntity))
          const orphans = chunks.filter((chunk) => ids.has(chunk.document_id))
          for (const chunk of orphans) {
            chunks.splice(chunks.indexOf(chunk), 1)
          }
          record(() => chunks.push(...orphans))
        }
        for (const row of deleted) {
          table.splice(table.indexOf(row), 1)
        }
        record(() => table.push(...deleted))
        return { affected: deleted.length }
      },
    }
  }

  /** The `DataSource` to inject. */
  dataSource(): DataSource {
    const manager = (undo?: (() => void)[]) => ({ getRepository: (entity: Entity) => this.repository(entity, undo) })
    const fake = {
      manager: manager(),
      getRepository: (entity: Entity) => this.repository(entity),
      transaction: async <T>(work: (transaction: ReturnType<typeof manager>) => Promise<T>): Promise<T> => {
        this.check('transaction')
        const undo: (() => void)[] = []
        try {
          return await work(manager(undo))
        } catch (error) {
          for (const step of undo.reverse()) {
            step()
          }
          throw error
        }
      },
    }
    return fake as unknown as DataSource
  }
}
