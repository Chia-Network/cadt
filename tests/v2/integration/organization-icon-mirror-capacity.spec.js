import { expect } from 'chai';
import { Sequelize } from 'sequelize';
import { migrations } from '../../../src/database/v2/migrations/index.js';
import ModelTypes from '../../../src/models/v2/organizations-v2.modeltypes.js';
import OrganizationsV2Mirror from '../../../src/models/v2/organizations-v2.model.mirror.js';

const name = '20261130120000-widen-organization-icon-v2';

describe('V2 organization icon mirror capacity', function () {
  it('registers the corrective migration and widens only mirror metadata', function () {
    expect(
      migrations.findIndex((entry) => entry.name === name),
    ).to.be.greaterThan(
      migrations.findIndex(
        (entry) => entry.name === '20250110120002-create-organizations-v2',
      ),
    );
    expect(OrganizationsV2Mirror.rawAttributes.icon.type.key).to.equal('TEXT');
    expect(
      OrganizationsV2Mirror.rawAttributes.icon.type.options.length,
    ).to.equal('medium');
    expect(ModelTypes.icon().toSql()).to.equal('VARCHAR(255)');
  });

  it('leaves SQLite schema and long source values unchanged in both directions', async function () {
    const db = new Sequelize('sqlite::memory:', { logging: false });
    try {
      await db.query('CREATE TABLE organizations (icon VARCHAR(255))');
      const value = 'data:image/png;base64,' + 'A'.repeat(135868);
      await db.query('INSERT INTO organizations VALUES (?)', {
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
      const [rows] = await db.query('SELECT * FROM organizations');
      expect(after).to.deep.equal(before);
      expect(rows).to.deep.equal([{ icon: value }]);
    } finally {
      await db.close();
    }
  });
});
