import { expect } from 'chai';
import { Sequelize } from 'sequelize';
import { migrations } from '../../src/database/migrations/index.js';
import ModelTypes from '../../src/models/locations/locations.modeltypes.js';
import { ProjectLocationMirror } from '../../src/models/locations/locations.model.mirror.js';

const name = '20261130120000-widen-location-geographic-identifier';

describe('V1 location mirror capacity', function () {
  it('registers the corrective migration and widens only mirror metadata', function () {
    expect(
      migrations.findIndex((entry) => entry.name === name),
    ).to.be.greaterThan(
      migrations.findIndex(
        (entry) => entry.name === '20211201195016-create-project-location.js',
      ),
    );
    expect(
      ProjectLocationMirror.rawAttributes.geographicIdentifier.type.toSql(),
    ).to.equal('VARCHAR(500)');
    const sourceType = ModelTypes.geographicIdentifier.type;
    expect(
      (typeof sourceType === 'function' ? sourceType() : sourceType).toSql(),
    ).to.equal('VARCHAR(255)');
    expect(
      ProjectLocationMirror.rawAttributes.geographicIdentifier.required,
    ).to.equal(true);
  });

  it('leaves SQLite schema and long source values unchanged in both directions', async function () {
    const db = new Sequelize('sqlite::memory:', { logging: false });
    try {
      await db.query(
        'CREATE TABLE projectLocations (geographicIdentifier VARCHAR(255))',
      );
      await db.query(
        'CREATE INDEX geo ON projectLocations (geographicIdentifier)',
      );
      const value = '🌲'.repeat(500);
      await db.query('INSERT INTO projectLocations VALUES (?)', {
        replacements: [value],
      });
      const [before] = await db.query(
        'SELECT * FROM sqlite_master ORDER BY name',
      );
      const entry = migrations.find((migration) => migration.name === name);
      expect(entry, 'registered corrective migration').to.exist;
      await entry.migration.up(db.getQueryInterface(), Sequelize);
      await entry.migration.down(db.getQueryInterface(), Sequelize);
      const [after] = await db.query(
        'SELECT * FROM sqlite_master ORDER BY name',
      );
      const [rows] = await db.query('SELECT * FROM projectLocations');
      expect(after).to.deep.equal(before);
      expect(rows).to.deep.equal([{ geographicIdentifier: value }]);
    } finally {
      await db.close();
    }
  });
});
