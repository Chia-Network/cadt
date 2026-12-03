import { expect } from 'chai';

import { Label, LabelUnit, Unit } from '../../src/models/index.js';
import { LabelMirror } from '../../src/models/labels/labels.model.mirror.js';
import { LabelUnitMirror } from '../../src/models/labelUnits/labelUnits.model.mirror.js';
import { UnitMirror } from '../../src/models/units/units.model.mirror.js';

/**
 * Mirror Label Attribute Tests (CAR-237)
 *
 * backfillMirror() upserts every attribute in the mirror model's
 * rawAttributes. If a mirror association adds an attribute that the mirror
 * table doesn't have, the whole table's backfill fails with
 * "Unknown column ... in 'field list'".
 *
 * That happened for the V1 label tables:
 * - LabelMirror got a phantom `labelId` because LabelMirror.init() passed a
 *   stray `foreignKey: 'labelId'` option, which overrode the foreign key of
 *   LabelMirror.belongsTo(Project).
 * - LabelUnitMirror got a phantom `unitWarehouseUnitId` because the mirror
 *   belongsToMany associations pointed at the SQLite Unit/Label models with
 *   a string `through`, so Sequelize derived its own otherKey.
 *
 * A fresh mirror therefore never received any labels or label_unit rows.
 * These tests assert each mirror model has exactly its source's attributes.
 */
describe('Mirror Label Attributes', function () {
  const assertSameAttributes = (name, source, mirror) => {
    const sourceAttrs = Object.keys(source.rawAttributes).sort();
    const mirrorAttrs = Object.keys(mirror.rawAttributes).sort();
    const extra = mirrorAttrs.filter((attr) => !sourceAttrs.includes(attr));
    expect(
      extra,
      `${name} mirror has attributes its table doesn't: ${extra.join(', ')}`,
    ).to.deep.equal([]);
    expect(mirrorAttrs).to.deep.equal(sourceAttrs);
  };

  it('LabelMirror has the same attributes as Label', function () {
    assertSameAttributes('label', Label, LabelMirror);
  });

  it('LabelUnitMirror has the same attributes as LabelUnit', function () {
    assertSameAttributes('label_unit', LabelUnit, LabelUnitMirror);
  });

  it('UnitMirror has the same attributes as Unit', function () {
    assertSameAttributes('unit', Unit, UnitMirror);
  });

  it('LabelMirror belongs to Project via warehouseProjectId', function () {
    expect(LabelMirror.associations.project.foreignKey).to.equal(
      'warehouseProjectId',
    );
  });
});
