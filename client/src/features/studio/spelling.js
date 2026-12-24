/*
 * How names from the effects catalog are written on screen. The catalog keeps After Effects' own names
 * ("Tint Color"): projects, expressions and the tools for AI assistants use them. The editor shows the
 * British spelling. Expressions accept both (controlFn in shared/studio/expressions.js).
 */
export const shownName = (s) => (typeof s === 'string'
  ? s.replace('Lumetri Color', 'Colour Grading').replace(/\b([Cc])olor/g, '$1olour') : s);
