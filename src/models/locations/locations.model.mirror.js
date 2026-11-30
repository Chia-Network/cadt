'use strict';

import { Model, Sequelize } from 'sequelize';

import { sequelizeMirror, initMirrorModel } from '../../database';
import ModelTypes from './locations.modeltypes.js';

class ProjectLocationMirror extends Model {}

initMirrorModel(() => {
  ProjectLocationMirror.init(
    {
      ...ModelTypes,
      geographicIdentifier: {
        ...ModelTypes.geographicIdentifier,
        type: Sequelize.STRING(500),
      },
    },
    {
      sequelize: sequelizeMirror,
      modelName: 'projectLocation',
      timestamps: true,
      timezone: '+00:00',
      define: {
        charset: 'utf8mb4',
        collate: 'utf8mb4_general_ci',
      },
      dialectOptions: {
        charset: 'utf8mb4',
        dateStrings: true,
        typeCast: true,
      },
    },
  );
});

export { ProjectLocationMirror };
