import { DatabaseSync } from "node:sqlite";

// Adapt just the subset of the `sql.js` API that `ankipack` uses for our decks.
export class Database extends DatabaseSync {
  constructor(bytes) {
    super(":memory:", { returnArrays: true });
    if (bytes !== undefined) {
      this.deserialize(bytes);
    }
  }

  run(sql, params) {
    if (params === undefined) {
      // Schema creation runs several statements at once.
      super.exec(sql);
    } else {
      this.prepare(sql).run(...params);
    }
  }

  export() {
    return this.serialize();
  }

  exec(sql) {
    const statement = this.prepare(sql);
    const values = statement.all();
    const columns = statement.columns().map(column => column.name);
    return values.length ? [{ columns, values }] : [];
  }
}
