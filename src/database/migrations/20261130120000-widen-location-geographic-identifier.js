'use strict';

export default {
  async up(queryInterface) {
    const dialect = queryInterface.sequelize.getDialect();
    if (dialect !== 'mysql' && dialect !== 'mariadb') return;

    const [rows] = await queryInterface.sequelize.query(
      'SHOW CREATE TABLE `projectLocations`',
    );
    // Reuse the complete server definition to preserve custom column attributes.
    const definition = rows[0]['Create Table']
      .match(/^\s*(`geographicIdentifier` [^\r\n]*),?$/m)?.[1]
      .replace(/,$/, '');
    const varchar = definition?.match(
      /^`geographicIdentifier` varchar\((\d+)\)/i,
    );
    if (!varchar) {
      if (
        /^`geographicIdentifier` (?:text|mediumtext|longtext)(?:\s|$)/i.test(
          definition,
        )
      )
        return;
      throw new Error(
        'projectLocations.geographicIdentifier has an unsupported column definition; manual schema review is required before widening to VARCHAR(500)',
      );
    }
    if (Number(varchar[1]) >= 500) return;

    try {
      // Refuse COPY fallback, which can silently change custom MariaDB indexes.
      await queryInterface.sequelize.query(
        `ALTER TABLE \`projectLocations\` MODIFY COLUMN ${definition.replace(/varchar\(\d+\)/i, 'varchar(500)')}, ALGORITHM=INPLACE`,
      );
    } catch (error) {
      throw new Error(
        `Unable to widen projectLocations.geographicIdentifier with ALGORITHM=INPLACE; manual schema review is required: ${error.message}`,
        { cause: error },
      );
    }
  },

  async down() {
    // Narrowing would risk truncating mirror data.
  },
};
