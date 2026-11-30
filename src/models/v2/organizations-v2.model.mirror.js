'use strict';

import { Model, Sequelize } from 'sequelize';
import {
  sequelizeV2Mirror,
  initMirrorModelV2,
} from '../../database/v2/index.js';
import ModelTypes from './organizations-v2.modeltypes.js';

class OrganizationsV2Mirror extends Model {}

initMirrorModelV2(() => {
  OrganizationsV2Mirror.init(
    { ...ModelTypes, icon: Sequelize.TEXT('medium') },
    {
      sequelize: sequelizeV2Mirror,
      modelName: 'OrganizationsV2Mirror',
      tableName: 'organizations',
      timestamps: true,
      createdAt: 'created_at',
      updatedAt: 'updated_at',
      underscored: true,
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

export default OrganizationsV2Mirror;
