import { QueryTypes } from 'sequelize';

// Advisory only: an optional mirror's encoding must not prevent CADT startup.
export const warnOnMirrorEncoding = async (db, logger, logPrefix = '') => {
  let name;

  try {
    if (!['mysql', 'mariadb'].includes(db.getDialect())) return;
    name = db.getDatabaseName();
    const [database] = await db.query(
      'SELECT DEFAULT_CHARACTER_SET_NAME AS charset FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = DATABASE()',
      { type: QueryTypes.SELECT },
    );
    if (!database?.charset)
      throw new Error('Database charset metadata is unavailable');

    // A changed database default does not convert existing table columns.
    // NULL charsets identify non-text columns and are intentionally excluded.
    const columns = await db.query(
      "SELECT TABLE_NAME AS tableName, COLUMN_NAME AS columnName, CHARACTER_SET_NAME AS charset FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND CHARACTER_SET_NAME IS NOT NULL AND CHARACTER_SET_NAME <> 'utf8mb4' ORDER BY TABLE_NAME, ORDINAL_POSITION",
      { type: QueryTypes.SELECT },
    );
    const issues = [];
    if (database.charset !== 'utf8mb4')
      issues.push(`database default is ${database.charset}`);
    if (columns.length) {
      const examples = columns
        .slice(0, 5)
        .map(
          ({ tableName, columnName, charset }) =>
            `${tableName}.${columnName} (${charset})`,
        );
      issues.push(
        `${columns.length} text columns use other encodings: ${examples.join(', ')}`,
      );
    }
    if (issues.length)
      logger.warn(
        `${logPrefix}MySQL mirror database '${name}' should use utf8mb4: ${issues.join('; ')}. Other encodings can reject or replace Unicode characters. CADT and mirroring will continue. Changing the database default alone does not convert existing columns.`,
      );
  } catch (error) {
    logger.warn(
      `${logPrefix}Could not check encoding of MySQL mirror database '${name}': ${error.message}. The mirror database and text columns should use utf8mb4. CADT and mirroring will continue.`,
    );
  }
};
