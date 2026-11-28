// Seeds (and updates) the built-in caption presets. Creates no accounts:
// register on the site, then run `npm run make-admin -- you@example.com`.
import './load-env.js';
import { PrismaClient } from '@prisma/client';
import { PRESETS } from '@capflow/shared';

const prisma = new PrismaClient();
const builtIn = [{ userId: null }, { userId: { isSet: false } }];

async function main() {
  console.log('Seeding presets...');

  const removed = await prisma.preset.deleteMany({
    where: { OR: builtIn, name: { notIn: PRESETS.map((p) => p.name) } },
  });
  if (removed.count) console.log(`  - removed ${removed.count} retired preset(s)`);

  for (const p of PRESETS) {
    const data = {
      description: p.description,
      styleConfig: JSON.stringify(p.style),
      isDefault: !!p.isDefault,
    };
    const existing = await prisma.preset.findFirst({ where: { name: p.name, OR: builtIn } });

    if (existing) {
      await prisma.preset.update({ where: { id: existing.id }, data });
      console.log(`  ~ ${p.name}`);
    } else {
      await prisma.preset.create({ data: { name: p.name, ...data } });
      console.log(`  + ${p.name}`);
    }
  }
  console.log('Done.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
