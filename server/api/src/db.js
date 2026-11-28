import { PrismaClient } from '@prisma/client';
import { config } from './config.js';

export const prisma = new PrismaClient({
  log: config.isProd ? ['error'] : ['warn', 'error'],
});

// Built-in presets have no owner. On MongoDB an unset field isn't the same as null, so match both.
export const builtInPresets = { OR: [{ userId: null }, { userId: { isSet: false } }] };
