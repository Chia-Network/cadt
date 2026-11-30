import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { expect } from 'chai';
import mysql from 'mysql2/promise';
import { Sequelize } from 'sequelize';
import { migrations as v1Migrations } from '../../src/database/migrations/index.js';
import { migrations as v2Migrations } from '../../src/database/v2/migrations/index.js';

const cases = [
  {
    table: 'projectLocations',
    column: 'geographicIdentifier',
    type: 'varchar(500)',
    migrations: v1Migrations,
    creation: '20211201195016-create-project-location.js',
    correction: '20261130120000-widen-location-geographic-identifier',
    values: ['a'.repeat(375), '森'.repeat(500), '🌲'.repeat(500)],
    wider: ['VARCHAR(700)', 'TEXT'],
    unsupported: 'CHAR(255)',
  },
  {
    table: 'organizations',
    column: 'icon',
    type: 'mediumtext',
    migrations: v2Migrations,
    creation: '20250110120002-create-organizations-v2',
    correction: '20261130120000-widen-organization-icon-v2',
    values: [7143, 135890].map(
      (size) => 'data:image/png;base64,' + 'A'.repeat(size - 22),
    ),
    wider: ['LONGTEXT'],
    unsupported: 'BLOB',
  },
];
const database = `cadt_capacity_test_${randomUUID().replaceAll('-', '')}`;

describe('Mirror field capacity on strict MySQL/MariaDB', function () {
  this.timeout(30000);
  let admin,
    sequelize,
    queryInterface,
    created = false;
  const query = async (sql, replacements = []) =>
    (await sequelize.query(sql, { replacements }))[0];
  const schema = async (table) =>
    (await query(`SHOW CREATE TABLE \`${table}\``))[0]['Create Table'];
  const columns = (table) =>
    query(
      'SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, CHARACTER_SET_NAME, COLLATION_NAME, COLUMN_COMMENT FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION',
      [database, table],
    );
  const indexes = async (table) =>
    (await query(`SHOW INDEX FROM \`${table}\``)).map((index) => {
      const definition = { ...index };
      delete definition.Cardinality; // Statistics can change after an ALTER.
      return definition;
    });
  const rows = (table) => query(`SELECT * FROM \`${table}\` ORDER BY id`);
  const insert = ({ table, column }, id, value) =>
    table === 'projectLocations'
      ? query(
          `INSERT INTO \`${table}\` (id, updatedAt, \`${column}\`) VALUES (?, '2026-01-01', ?)`,
          [String(id), value],
        )
      : query(`INSERT INTO \`${table}\` (id, \`${column}\`) VALUES (?, ?)`, [
          id,
          value,
        ]);

  before(async function () {
    for (const key of ['HOST', 'USER', 'PASSWORD']) {
      if (!process.env[`CADT_MIGRATION_TEST_${key}`])
        throw new Error(
          `CADT_MIGRATION_TEST_${key} is required; use a disposable database server`,
        );
    }
    const connection = {
      host: process.env.CADT_MIGRATION_TEST_HOST,
      port: Number(process.env.CADT_MIGRATION_TEST_PORT || 3306),
      user: process.env.CADT_MIGRATION_TEST_USER,
      password: process.env.CADT_MIGRATION_TEST_PASSWORD,
      charset: 'utf8mb4',
    };
    admin = await mysql.createConnection(connection);
    const [[{ version }]] = await admin.query('SELECT VERSION() AS version');
    console.log(`Capacity tests server: ${version}`);
    await admin.query(
      `CREATE DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
    created = true;
    sequelize = new Sequelize(database, connection.user, connection.password, {
      dialect: 'mysql',
      host: connection.host,
      port: connection.port,
      logging: false,
      pool: { max: 2 },
      dialectOptions: { charset: 'utf8mb4' },
      hooks: {
        afterConnect: async (client) =>
          client
            .promise()
            .query(
              "SET SESSION sql_mode = 'STRICT_ALL_TABLES,NO_ENGINE_SUBSTITUTION'",
            ),
      },
    });
    queryInterface = sequelize.getQueryInterface();
  });
  after(async function () {
    try {
      if (sequelize) await sequelize.close();
      if (created) await admin.query(`DROP DATABASE \`${database}\``);
    } finally {
      if (admin) await admin.end();
    }
  });

  for (const fixture of cases) {
    const { table, column, type, migrations, correction, creation, values } =
      fixture;
    const up = async () => {
      const entry = migrations.find(({ name }) => name === correction);
      expect(entry, 'registered corrective migration').to.exist;
      await entry.migration.up(queryInterface, Sequelize);
    };
    describe(`${table}.${column}`, function () {
      beforeEach(async function () {
        await migrations
          .find(({ name }) => name === creation)
          .migration.up(queryInterface, Sequelize);
      });
      afterEach(async function () {
        if (sequelize) await queryInterface.dropTable(table);
      });

      it('rejects observed oversized values before migration and roundtrips inserts/updates afterward, preserving data and indexes', async function () {
        await query(
          `CREATE INDEX capacity_lookup ON \`${table}\` (\`${column}\`${table === 'organizations' ? '(191)' : ''})`,
        );
        await insert(fixture, 1, 'Existing 森');
        const oldRows = await rows(table);
        const oldIndexes = await indexes(table);
        const oldColumns = await columns(table);
        for (const value of values)
          await assert.rejects(
            () => insert(fixture, 2, value),
            (error) => error.original?.code === 'ER_DATA_TOO_LONG',
          );
        await up();
        expect(await rows(table)).to.deep.equal(oldRows);
        expect(await indexes(table)).to.deep.equal(oldIndexes);
        expect(await columns(table)).to.deep.equal(
          oldColumns.map((definition) =>
            definition.COLUMN_NAME === column
              ? { ...definition, COLUMN_TYPE: type }
              : definition,
          ),
        );
        for (const [index, value] of values.entries()) {
          await insert(fixture, index + 2, value);
          await query(
            `UPDATE \`${table}\` SET \`${column}\` = ? WHERE id = ?`,
            [value, '1'],
          );
          const saved = await query(
            `SELECT \`${column}\` AS value FROM \`${table}\` WHERE id IN (?, ?) ORDER BY id`,
            ['1', String(index + 2)],
          );
          expect(saved.map((row) => row.value)).to.deep.equal([value, value]);
        }
        if (table === 'projectLocations')
          await assert.rejects(
            () => insert(fixture, 99, 'z'.repeat(501)),
            (error) => error.original?.code === 'ER_DATA_TOO_LONG',
          );
        const after = await schema(table);
        const savedRows = await rows(table);
        await up();
        await migrations
          .find(({ name }) => name === correction)
          .migration.down(queryInterface, Sequelize);
        expect(await schema(table)).to.equal(after);
        expect(await rows(table)).to.deep.equal(savedRows);
      });

      for (const nullable of [true, false]) {
        it(`preserves custom charset, collation, ${nullable ? 'NULL' : 'NOT NULL'}, quoted default/comment and unrelated columns`, async function () {
          const value = "Default ' comma, `name` \\ forest";
          const charset = table === 'organizations' ? 'latin1' : 'utf8mb4';
          await query(
            `ALTER TABLE \`${table}\` MODIFY COLUMN \`${column}\` VARCHAR(255) CHARACTER SET ${charset} COLLATE ${charset}_bin ${nullable ? 'NULL' : 'NOT NULL'} DEFAULT ? COMMENT ?`,
            [value, value],
          );
          const before = await columns(table);
          await insert(fixture, 1, nullable ? null : 'retained');
          await up();
          expect(await columns(table)).to.deep.equal(
            before.map((definition) =>
              definition.COLUMN_NAME === column
                ? { ...definition, COLUMN_TYPE: type }
                : definition,
            ),
          );
          expect((await rows(table))[0][column]).to.equal(
            nullable ? null : 'retained',
          );
          await query(
            `UPDATE \`${table}\` SET \`${column}\` = DEFAULT WHERE id = ?`,
            ['1'],
          );
          expect((await rows(table))[0][column]).to.equal(value);
        });
      }

      if (table === 'projectLocations') {
        it('rejects a COPY-required latin1 widening without changing data or attributes', async function () {
          await query(
            `ALTER TABLE \`${table}\` MODIFY COLUMN \`${column}\` VARCHAR(255) CHARACTER SET latin1 COLLATE latin1_bin`,
          );
          await insert(fixture, 1, 'retained');
          const before = await schema(table);
          const saved = await rows(table);
          await assert.rejects(
            up,
            (error) =>
              error.cause?.original?.code ===
              'ER_ALTER_OPERATION_NOT_SUPPORTED_REASON',
          );
          expect(await schema(table)).to.equal(before);
          expect(await rows(table)).to.deep.equal(saved);
        });
      }

      for (const wider of fixture.wider) {
        it(`never shrinks an existing ${wider} column or its values`, async function () {
          await query(
            `ALTER TABLE \`${table}\` MODIFY COLUMN \`${column}\` ${wider}`,
          );
          const value = '森'.repeat(table === 'organizations' ? 140000 : 700);
          await insert(fixture, 1, value);
          const before = await schema(table);
          await up();
          expect(await schema(table)).to.equal(before);
          expect((await rows(table))[0][column]).to.equal(value);
        });
      }

      it('rejects unsupported column definitions without changing schema or data', async function () {
        await query(
          `ALTER TABLE \`${table}\` MODIFY COLUMN \`${column}\` ${fixture.unsupported}`,
        );
        await insert(fixture, 1, 'retained');
        const before = await schema(table);
        const saved = await rows(table);
        await assert.rejects(up, /unsupported.*manual schema review/i);
        expect(await schema(table)).to.equal(before);
        expect(await rows(table)).to.deep.equal(saved);
      });

      it('refuses unsafe full-column indexes without changing schema, indexes or data', async function () {
        if (table === 'projectLocations') {
          await query(
            `ALTER TABLE \`${table}\` CONVERT TO CHARACTER SET utf8mb3 COLLATE utf8mb3_general_ci, ROW_FORMAT=COMPACT`,
          );
        }
        await query(
          `CREATE UNIQUE INDEX capacity_full ON \`${table}\` (\`${column}\`)`,
        );
        await insert(fixture, 1, 'retained');
        const before = await schema(table);
        const oldIndexes = await indexes(table);
        const saved = await rows(table);
        await assert.rejects(up, /manual schema review/i);
        expect(await schema(table)).to.equal(before);
        expect(await indexes(table)).to.deep.equal(oldIndexes);
        expect(await rows(table)).to.deep.equal(saved);
      });
    });
  }
});
