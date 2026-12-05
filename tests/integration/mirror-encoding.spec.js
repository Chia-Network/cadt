import { expect } from 'chai';
import sinon from 'sinon';
import { warnOnMirrorEncoding } from '../../src/database/mirror-encoding.js';

describe('Mirror encoding warnings', function () {
  const fixture = (charset = 'utf8mb4', columns = []) => {
    const query = sinon.stub();
    query.onFirstCall().resolves([{ charset }]);
    query.onSecondCall().resolves(columns);
    return {
      db: {
        getDialect: () => 'mysql',
        getDatabaseName: () => 'mirror_test',
        query,
      },
      logger: { warn: sinon.spy() },
    };
  };

  it('is quiet for a utf8mb4 database with no incompatible text columns', async function () {
    const { db, logger } = fixture();
    await warnOnMirrorEncoding(db, logger);
    expect(logger.warn.called).to.equal(false);
    expect(db.query.callCount).to.equal(2);
  });

  for (const charset of ['latin1', 'utf8mb3']) {
    it(`warns without rejecting setup when the database default is ${charset}`, async function () {
      const { db, logger } = fixture(charset);
      await warnOnMirrorEncoding(db, logger, '[v2]: ');
      expect(logger.warn.calledOnce).to.equal(true);
      expect(logger.warn.firstCall.args[0]).to.include('[v2]: ');
      expect(logger.warn.firstCall.args[0]).to.include('mirror_test');
      expect(logger.warn.firstCall.args[0]).to.include(charset);
      expect(logger.warn.firstCall.args[0]).to.include('utf8mb4');
      expect(logger.warn.firstCall.args[0]).to.include('continue');
    });
  }

  it('warns about existing legacy columns even when the database default is utf8mb4', async function () {
    const { db, logger } = fixture('utf8mb4', [
      { tableName: 'projects', columnName: 'description', charset: 'latin1' },
    ]);
    await warnOnMirrorEncoding(db, logger);
    expect(logger.warn.calledOnce).to.equal(true);
    expect(logger.warn.firstCall.args[0]).to.include('projects.description');
    expect(logger.warn.firstCall.args[0]).to.include('latin1');
    expect(logger.warn.firstCall.args[0]).to.include('default alone');
  });

  it('bounds the column examples in a large legacy schema', async function () {
    const { db, logger } = fixture(
      'latin1',
      Array.from({ length: 20 }, (_, i) => ({
        tableName: 'projects',
        columnName: `field_${i}`,
        charset: 'latin1',
      })),
    );
    await warnOnMirrorEncoding(db, logger);
    const message = logger.warn.firstCall.args[0];
    expect(message).to.include('20 text columns');
    expect(message).to.include('projects.field_0');
    expect(message).not.to.include('projects.field_5');
  });

  it('reports an unavailable metadata check without throwing', async function () {
    const { db, logger } = fixture();
    db.query.onFirstCall().rejects(new Error('Metadata access denied'));
    await warnOnMirrorEncoding(db, logger);
    expect(logger.warn.calledOnce).to.equal(true);
    expect(logger.warn.firstCall.args[0]).to.include('Metadata access denied');
    expect(logger.warn.firstCall.args[0]).to.include('continue');
  });

  it('does not report a successful check when database metadata is missing', async function () {
    const { db, logger } = fixture();
    db.query.onFirstCall().resolves([]);
    await warnOnMirrorEncoding(db, logger);
    expect(logger.warn.calledOnce).to.equal(true);
  });

  it('skips SQLite without querying MySQL metadata', async function () {
    const { db, logger } = fixture();
    db.getDialect = () => 'sqlite';
    await warnOnMirrorEncoding(db, logger);
    expect(db.query.called).to.equal(false);
    expect(logger.warn.called).to.equal(false);
  });
});
