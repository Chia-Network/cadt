'use strict';

export default {
  async up(queryInterface) {
    const dialect = queryInterface.sequelize.getDialect();
    if (dialect !== 'mysql' && dialect !== 'mariadb') return;

    const [rows] = await queryInterface.sequelize.query(
      'SHOW CREATE TABLE `organizations`',
    );
    // Retain the complete definition, including custom collation and comments.
    const definition = rows[0]['Create Table']
      .match(/^\s*(`icon` [^\r\n]*),?$/m)?.[1]
      .replace(/,$/, '');
    if (/^`icon` (?:mediumtext|longtext)(?:\s|$)/i.test(definition)) return;
    if (!/^`icon` (?:varchar\(\d+\)|tinytext|text)(?:\s|$)/i.test(definition)) {
      throw new Error(
        'organizations.icon has an unsupported column definition; manual schema review is required before widening to MEDIUMTEXT',
      );
    }

    // VARCHAR -> MEDIUMTEXT requires COPY. A full-column index cannot retain
    // its definition on TEXT; MariaDB may silently replace unique BTREE by HASH.
    const [indexes] = await queryInterface.sequelize.query(
      'SHOW INDEX FROM `organizations`',
    );
    if (
      indexes.some(
        ({ Column_name, Sub_part }) =>
          Column_name === 'icon' && Sub_part === null,
      )
    ) {
      throw new Error(
        'organizations.icon has a full-column index; manual schema review is required before widening to MEDIUMTEXT',
      );
    }

    let widened = definition.replace(
      /^(`icon` )(?:varchar\(\d+\)|tinytext|text)/i,
      '$1mediumtext',
    );
    // MySQL requires text literal defaults to be expressions. Wrapping the
    // original quoted literal preserves escaping and the effective default;
    // MariaDB accepts this syntax as well (the mysql dialect can use either).
    widened = widened.replace(
      /^(`icon` mediumtext(?: CHARACTER SET \w+)?(?: COLLATE \w+)?(?: NOT NULL| NULL)? DEFAULT )('(?:[^'\\]|\\.|'')*')/i,
      '$1($2)',
    );
    try {
      await queryInterface.sequelize.query(
        `ALTER TABLE \`organizations\` MODIFY COLUMN ${widened}, ALGORITHM=COPY`,
      );
    } catch (error) {
      throw new Error(
        `Unable to widen organizations.icon to MEDIUMTEXT; manual schema review is required: ${error.message}`,
        { cause: error },
      );
    }
  },

  async down() {
    // Narrowing would risk truncating mirror data.
  },
};
