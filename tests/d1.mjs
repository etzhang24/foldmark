import { DatabaseSync } from 'node:sqlite'

// Run the actual Worker SQL under SQLite and the same all-or-nothing
// transaction boundaries as D1.batch, without a network connection.
export function makeDB() {
  const db = new DatabaseSync(':memory:')
  return {
    db,
    close: () => db.close(),
    prepare(sql) {
      const args = []
      return {
        sql,
        args,
        bind(...values) {
          args.push(...values)
          return this
        },
        async first() {
          return db.prepare(sql).get(...args) ?? null
        },
      }
    },
    async batch(statements) {
      db.exec('BEGIN')
      try {
        const result = statements.map(({ sql, args }) => {
          const query = db.prepare(sql)
          if (query.columns().length) return { results: query.all(...args), meta: { changes: 0 } }
          const { changes } = query.run(...args)
          return { results: [], meta: { changes } }
        })
        db.exec('COMMIT')
        return result
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
  }
}
