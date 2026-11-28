/**
 * Word animations: the single list shared by the schema, the editor UI and (by id) the
 * worker (server/worker/capflow_worker/captions/animations.py) and preview CSS
 * (client/src/app/globals.css, `.caption-anim-<id>`).
 *
 * Every animation plays on the word while it is spoken. With "Build Line Word by Word"
 * on, it is also the word's entrance, so motion animations make words fly in.
 */
export const ANIMATION_GROUPS = [
  {
    id: 'motion',
    label: '🎬 Motion Entrances',
    className: 'text-fuchsia-400',
    options: [
      { value: 'drop-in', label: 'Drop In', emoji: '⬇️' },
      { value: 'rise-pop', label: 'Rise Pop', emoji: '⬆️' },
      { value: 'glide-left', label: 'Glide Left', emoji: '⬅️' },
      { value: 'glide-right', label: 'Glide Right', emoji: '➡️' },
      { value: 'punch-left', label: 'Punch Left', emoji: '👊' },
      { value: 'punch-right', label: 'Punch Right', emoji: '🤜' },
      { value: 'spin-in', label: 'Spin In', emoji: '🌀' },
      { value: 'swing', label: 'Pendulum Swing', emoji: '🎐' },
      { value: 'tilt-3d', label: '3D Card Turn', emoji: '🃏' },
      { value: 'slide-up-mask', label: 'Masked Rise', emoji: '🎬' },
    ],
  },
  {
    id: 'impact',
    label: '🔥 Viral Impact',
    className: 'text-orange-400',
    options: [
      { value: 'slam', label: 'Impact Slam', emoji: '💥' },
      { value: 'stamp', label: 'Rubber Stamp', emoji: '🔖' },
      { value: 'elastic-pop', label: 'Elastic Pop', emoji: '🎈' },
      { value: 'shake', label: 'Quake Shake', emoji: '⚡' },
      { value: 'wobble', label: 'Wobble', emoji: '🌊' },
      { value: 'rubber-band', label: 'Rubber Band', emoji: '🚀' },
      { value: 'jelly', label: 'Jelly Skew', emoji: '🍮' },
      { value: 'flip', label: '3D Flip', emoji: '✨' },
      { value: 'pulse-throb', label: 'Throb', emoji: '🔥' },
      { value: 'heartbeat', label: 'Heartbeat', emoji: '💓' },
      { value: 'pop', label: 'Classic Pop', emoji: '🍿' },
      { value: 'bounce', label: 'Bouncy Spring', emoji: '🏀' },
    ],
  },
  {
    id: 'light',
    label: '💡 Light & Color',
    className: 'text-cyan-400',
    options: [
      { value: 'color-flash', label: 'White Flash', emoji: '📸' },
      { value: 'neon-flicker', label: 'Neon Flicker', emoji: '🪩' },
      { value: 'blur-reveal', label: 'Blur Reveal', emoji: '🌫️' },
      { value: 'glitch', label: 'Glitch', emoji: '👾' },
      { value: 'glow', label: 'Luminous Glow', emoji: '💡' },
      { value: 'shimmer', label: 'Shimmer', emoji: '💎' },
    ],
  },
  {
    id: 'clean',
    label: '🚀 Clean & SaaS',
    className: 'text-indigo-400',
    options: [
      { value: 'popup', label: 'Notification Pop', emoji: '📱' },
      { value: 'slide-up-spring', label: 'Spring Rise', emoji: '📐' },
      { value: 'slide-up-cascade', label: 'Cascade Rise', emoji: '🪜' },
      { value: 'slide-up-fade', label: 'Float & Fade', emoji: '🎈' },
      { value: 'slide-up', label: 'Slide Up', emoji: '📈' },
      { value: 'zoom-in', label: 'Punchy Zoom', emoji: '🔍' },
      { value: 'float', label: 'Bento Float', emoji: '🍱' },
      { value: 'typewriter', label: 'Typewriter', emoji: '💻' },
      { value: 'fade-in', label: 'Fade In', emoji: '🌙' },
      { value: 'none', label: 'None (Static)', emoji: '⏹️' },
    ],
  },
];

export const ANIMATION_IDS = ANIMATION_GROUPS.flatMap((group) => group.options.map((option) => option.value));

const LABELS = Object.fromEntries(ANIMATION_GROUPS.flatMap((g) => g.options.map((o) => [o.value, o.label])));

/** Human label for an animation id ("glide-left" -> "Glide Left"). */
export const animationLabel = (id) => LABELS[id] || id;
