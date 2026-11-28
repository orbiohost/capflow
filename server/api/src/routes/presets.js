import { Router } from 'express';
import { CaptionStyleSchema } from '@capflow/shared';
import { builtInPresets, prisma } from '../db.js';
import { badRequest } from '../lib/errors.js';
import { requireUser } from '../middleware/auth.js';

const router = Router();

function withStyle(preset) {
  let style = {};
  try {
    style = JSON.parse(preset.styleConfig);
  } catch {
    // a broken preset shouldn't take the whole list down
  }
  return { ...preset, style };
}

// Built-in presets, plus the user's own when signed in. Public, the landing page uses it too.
router.get('/', async (req, res) => {
  const owners = req.user ? [...builtInPresets.OR, { userId: req.user.id }] : builtInPresets.OR;
  const presets = await prisma.preset.findMany({
    where: { OR: owners },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
  });
  res.json({ presets: presets.map(withStyle) });
});

router.post('/', requireUser, async (req, res) => {
  const { name, description, style } = req.body ?? {};
  const cleanName = typeof name === 'string' ? name.trim().slice(0, 60) : '';
  if (!cleanName) throw badRequest('Preset name is required');

  const count = await prisma.preset.count({ where: { userId: req.user.id } });
  if (count >= 100) throw badRequest('You can save up to 100 presets');

  const validStyle = CaptionStyleSchema.parse(style);
  const preset = await prisma.preset.create({
    data: {
      userId: req.user.id,
      name: cleanName,
      description: typeof description === 'string' ? description.trim().slice(0, 200) || null : null,
      styleConfig: JSON.stringify(validStyle),
      isDefault: false,
    },
  });
  res.status(201).json({ preset: { ...preset, style: validStyle } });
});

export default router;
