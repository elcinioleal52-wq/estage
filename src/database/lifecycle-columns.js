const lifecycleColumnsByPool = new WeakMap();

export function getLifecycleColumns(pool, queryExecutor = pool) {
  let columns = lifecycleColumnsByPool.get(pool);
  if (!columns) {
    columns = queryExecutor.execute(
      `SELECT TABLE_NAME, COLUMN_NAME
       FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE()
         AND TABLE_NAME IN ('courses', 'classes', 'trainers', 'students')
         AND COLUMN_NAME IN ('is_active', 'is_archived')`,
    ).then(([rows]) => new Set(
      rows.map((row) =>
        `${String(row.TABLE_NAME ?? row.table_name).toLowerCase()}.${String(row.COLUMN_NAME ?? row.column_name).toLowerCase()}`,
      ),
    ));
    lifecycleColumnsByPool.set(pool, columns);
  }
  return columns;
}

export function hasLifecycleColumn(columns, table, column) {
  return columns.has(`${table}.${column}`);
}
