/*
 * The editors in the admin Design Studio. Each tool edits one kind of reusable design document
 * that the motion engine (features/motion) can draw. To add one (titles, lower thirds, ...),
 * give it a document format in shared/src/design, an editor under features/design-studio,
 * and an entry here: the Design Studio page lists whatever is in this array.
 */
import { Captions } from 'lucide-react';

export const DESIGN_TOOLS = [
  {
    id: 'captions',
    name: 'Caption styles',
    description: 'Word-by-word caption looks: word styles with ids and rules, plates, and keyframed motion on the caption, lines, words or letters.',
    href: '/admin/design-studio/captions',
    icon: Captions,
    usedIn: ['Studio template picker', 'Studio preview & export'],
  },
];
