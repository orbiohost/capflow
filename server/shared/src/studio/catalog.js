/* Everything the libraries offer, shared by the panels and the renderer. */

/** Looks: colour adjustments blended in by the clip's filter intensity. */
export const FILTERS = [
  { id: 'cinematic', name: 'Cinematic', color: { contrast: 18, saturation: -12, temperature: -6, shadows: -10, highlights: -12, vignette: 25, wheels: { lift: [-0.02, 0.02, 0.05], gain: [0.05, 0.02, -0.02] } } },
  { id: 'teal-orange', name: 'Teal & Orange', color: { contrast: 12, saturation: 10, wheels: { lift: [-0.04, 0.03, 0.08], gain: [0.08, 0.03, -0.05] } } },
  { id: 'vintage', name: 'Vintage', color: { saturation: -28, temperature: 22, contrast: -8, vignette: 35, wheels: { lift: [0.06, 0.05, 0.03] } } },
  { id: 'bw', name: 'B&W', color: { saturation: -100, contrast: 18 } },
  { id: 'noir', name: 'Noir', color: { saturation: -100, contrast: 45, shadows: -20, vignette: 45 } },
  { id: 'warm', name: 'Warm', color: { temperature: 32, tint: 4, saturation: 8 } },
  { id: 'cool', name: 'Cool', color: { temperature: -32, saturation: 4 } },
  { id: 'vivid', name: 'Vivid', color: { saturation: 30, vibrance: 30, contrast: 10 } },
  { id: 'fade', name: 'Faded', color: { contrast: -22, saturation: -15, wheels: { lift: [0.08, 0.08, 0.08] } } },
  { id: 'moody', name: 'Moody', color: { exposure: -10, contrast: 20, saturation: -20, temperature: -10, vignette: 40 } },
  { id: 'sunset', name: 'Sunset', color: { temperature: 40, tint: 12, saturation: 15, highlights: -10 } },
  { id: 'cyberpunk', name: 'Cyberpunk', color: { tint: 30, temperature: -25, contrast: 22, saturation: 25 } },
  { id: 'pastel', name: 'Pastel', color: { contrast: -25, saturation: -10, brightness: 12, highlights: -15 } },
  { id: 'sepia', name: 'Sepia', color: { saturation: -100, temperature: 45, contrast: 5 } },
  { id: 'film', name: 'Film Stock', color: { contrast: 8, saturation: -8, wheels: { lift: [0.03, 0.02, 0.0], gamma: [0.0, 0.02, 0.0] }, vignette: 18 } },
];

/** Effect categories, in the order the library and the inspector show them. */
export const EFFECT_CATEGORIES = [
  ['Blur', 'Blur & focus'],
  ['Distort', 'Distort & warp'],
  ['Stylize', 'Stylize & art'],
  ['Color', 'Colour FX'],
  ['Retro', 'Retro & film'],
  ['Light', 'Light & glow'],
  ['Motion', 'Motion & beat'],
];

/**
 * Effects. `gl` ones run in the shader (engine/gl.js), the others are 2D passes in the compositor.
 * `group` is the category, `hot` also lists it under Trending, `params` are option lists
 * (the first entry is the default), `intensity` overrides the default strength.
 */
export const EFFECTS = [
  // blur & focus
  { type: 'blur', name: 'Blur', group: 'Blur' },
  { type: 'zoomBlur', name: 'Zoom blur', group: 'Blur', gl: true, hot: true },
  { type: 'spinBlur', name: 'Spin blur', group: 'Blur', gl: true },
  { type: 'motionBlur', name: 'Motion blur', group: 'Blur', gl: true, params: { mode: ['horizontal', 'vertical', 'diagonal'] } },
  { type: 'tiltShift', name: 'Tilt-shift', group: 'Blur', gl: true, hot: true },
  // distort & warp
  { type: 'glitch', name: 'Glitch', group: 'Distort', gl: true, hot: true },
  { type: 'rgbSplit', name: 'RGB split', group: 'Distort', gl: true },
  { type: 'chromatic', name: 'Chromatic aberration', group: 'Distort', gl: true, hot: true },
  { type: 'mirror', name: 'Mirror', group: 'Distort', gl: true, params: { mode: ['horizontal', 'vertical', 'quad'] } },
  { type: 'kaleidoscope', name: 'Kaleidoscope', group: 'Distort', gl: true, hot: true, params: { mode: ['6 segments', '4 segments', '8 segments', '12 segments'] } },
  { type: 'pixelate', name: 'Pixelate', group: 'Distort', gl: true },
  { type: 'fisheye', name: 'Fisheye', group: 'Distort', gl: true, hot: true },
  { type: 'swirl', name: 'Swirl', group: 'Distort', gl: true },
  { type: 'wave', name: 'Wave', group: 'Distort', gl: true },
  { type: 'ripple', name: 'Water ripple', group: 'Distort', gl: true },
  { type: 'jelly', name: 'Jelly wobble', group: 'Distort', gl: true },
  // stylize & art
  { type: 'neonEdges', name: 'Neon edges', group: 'Stylize', gl: true, hot: true },
  { type: 'sketch', name: 'Pencil sketch', group: 'Stylize', gl: true, hot: true },
  { type: 'comic', name: 'Comic', group: 'Stylize', gl: true },
  { type: 'halftone', name: 'Halftone', group: 'Stylize', gl: true },
  { type: 'posterize', name: 'Posterize', group: 'Stylize', gl: true },
  { type: 'emboss', name: 'Emboss', group: 'Stylize', gl: true },
  // colour fx
  { type: 'duotone', name: 'Duotone', group: 'Color', gl: true, hot: true, intensity: 0.85, params: { mode: ['sunset', 'ocean', 'neon', 'forest', 'mono'] } },
  { type: 'colorPop', name: 'Colour pop', group: 'Color', gl: true, hot: true, intensity: 0.9, params: { mode: ['red', 'yellow', 'green', 'blue'] } },
  { type: 'rainbow', name: 'Rainbow shift', group: 'Color', gl: true },
  { type: 'thermal', name: 'Thermal camera', group: 'Color', gl: true, intensity: 0.9 },
  { type: 'nightVision', name: 'Night vision', group: 'Color', gl: true, intensity: 0.9 },
  { type: 'invert', name: 'Invert', group: 'Color', gl: true },
  // retro & film
  { type: 'vhs', name: 'VHS', group: 'Retro', gl: true, hot: true },
  { type: 'crt', name: 'CRT screen', group: 'Retro', gl: true, hot: true },
  { type: 'grain', name: 'Film grain', group: 'Retro', gl: true },
  { type: 'oldFilm', name: 'Old film', group: 'Retro', gl: true },
  { type: 'dither', name: '8-bit dither', group: 'Retro', gl: true },
  // light & glow
  { type: 'glow', name: 'Glow', group: 'Light' },
  { type: 'bloom', name: 'Bloom', group: 'Light', gl: true, hot: true },
  { type: 'shine', name: 'Shine sweep', group: 'Light', gl: true },
  { type: 'lensFlare', name: 'Lens flare', group: 'Light' },
  { type: 'flash', name: 'Flash', group: 'Light', gl: true },
  { type: 'vignette', name: 'Vignette', group: 'Light', gl: true, intensity: 0.5 },
  // motion & beat
  { type: 'shake', name: 'Shake', group: 'Motion' },
  { type: 'zoomPulse', name: 'Beat zoom', group: 'Motion', gl: true, hot: true },
  { type: 'strobe', name: 'Strobe', group: 'Motion', gl: true },
];

/** Effects the shader runs. */
export const GL_EFFECTS = new Set(EFFECTS.filter((e) => e.gl).map((e) => e.type));
export const effectDef = (type) => EFFECTS.find((e) => e.type === type);
/** Starting strength and options for a newly added effect (everything but its id). */
export function effectDefaults(type) {
  const def = effectDef(type);
  const params = {};
  for (const [k, list] of Object.entries(def?.params || {})) params[k] = list[0];
  return { type, intensity: def?.intensity ?? 0.6, params };
}
/** Effects by category, in category order (`Trending` first when `withTrending`). */
export function effectsByCategory(list = EFFECTS, withTrending = false) {
  const out = EFFECT_CATEGORIES.map(([id, label]) => ({ id, label, items: list.filter((e) => e.group === id) }));
  if (withTrending) out.unshift({ id: 'Trending', label: 'Trending', items: list.filter((e) => e.hot) });
  return out.filter((g) => g.items.length);
}

export const BLEND_MODES = [
  ['normal', 'Normal'], ['dissolve', 'Dissolve'], ['dancingDissolve', 'Dancing dissolve'],
  ['darken', 'Darken'], ['multiply', 'Multiply'], ['color-burn', 'Color burn'], ['linear-burn', 'Linear burn'], ['darker-color', 'Darker color'],
  ['add', 'Add (linear dodge)'], ['lighten', 'Lighten'], ['screen', 'Screen'], ['color-dodge', 'Color dodge'], ['lighter-color', 'Lighter color'],
  ['overlay', 'Overlay'], ['soft-light', 'Soft light'], ['hard-light', 'Hard light'], ['linear-light', 'Linear light'], ['vivid-light', 'Vivid light'], ['pin-light', 'Pin light'], ['hard-mix', 'Hard mix'],
  ['difference', 'Difference'], ['exclusion', 'Exclusion'], ['subtract', 'Subtract'], ['divide', 'Divide'],
  ['hue', 'Hue'], ['saturation', 'Saturation'], ['color', 'Color'], ['luminosity', 'Luminosity'],
  ['stencilAlpha', 'Stencil alpha'], ['stencilLuma', 'Stencil luma'], ['silhouetteAlpha', 'Silhouette alpha'], ['silhouetteLuma', 'Silhouette luma'],
  ['alphaAdd', 'Alpha add'], ['luminescentPremul', 'Luminescent premul'],
];
// After Effects names that canvas spells differently
const OPS = {
  add: 'lighter', stencilAlpha: 'destination-in', silhouetteAlpha: 'destination-out',
  // no canvas has these (engine/mixer.js draws them): the nearest one, where there is no GPU
  dissolve: 'source-over', dancingDissolve: 'source-over', 'linear-burn': 'multiply', 'darker-color': 'darken', 'lighter-color': 'lighten',
  'linear-light': 'hard-light', 'vivid-light': 'hard-light', 'pin-light': 'hard-light', 'hard-mix': 'hard-light', subtract: 'difference', divide: 'color-dodge',
  stencilLuma: 'destination-in', silhouetteLuma: 'destination-out', alphaAdd: 'lighter', luminescentPremul: 'source-over',
};
export const compositeOp = (blend) => (!blend || blend === 'normal' ? 'source-over' : OPS[blend] || blend);

/** Transition packs, in the order the library shows them. */
export const TRANSITION_CATEGORIES = [
  ['trend26', '2026 trends'],
  ['morph', 'AI morph'],
  ['cutout', 'AI cutout'],
  ['aiVision', 'AI vision'],
  ['tween', 'Motion tween'],
  ['seamless', 'Seamless'],
  ['basic', 'Basic'],
  ['slide', 'Slide & push'],
  ['wipe', 'Wipe & shape'],
  ['zoom', 'Zoom & spin'],
  ['blur', 'Zoom & blur'],
  ['motion', '3D & motion'],
  ['camera', 'Camera motion'],
  ['shake', 'Shake'],
  ['glitch', 'Glitch & retro'],
  ['light', 'Light & flash'],
  ['paper', 'Paper & print'],
  ['shatter', 'Shatter & break'],
  ['ink', 'Ink & paint'],
  ['elements', 'Fire, water & sky'],
  ['screens', 'Screens & pixels'],
  ['geo', 'Geometric'],
  ['social', 'Social & UI'],
];

/** `cat` is the pack; `hot` puts it in the Trending pack as well. */
export const TRANSITIONS = [
  // 2026 trends: short-form edit styles (speed ramps, liquid glass, beat-synced hits, collage reveals)
  { id: 'velocityZoom', name: 'Velocity zoom', cat: 'trend26', hot: true },
  { id: 'chromaticZoom', name: 'Chromatic zoom', cat: 'trend26', hot: true },
  { id: 'liquidGlass', name: 'Liquid glass', cat: 'trend26', hot: true },
  { id: 'liquidWarp', name: 'Liquid warp', cat: 'trend26', hot: true },
  { id: 'beatFlash', name: 'Beat flash', cat: 'trend26', hot: true, color: '#ffffff' },
  { id: 'sliceShift', name: 'Slice shift', cat: 'trend26', hot: true },
  { id: 'gridReveal', name: 'Grid reveal', cat: 'trend26', hot: true },
  { id: 'parallaxSplit', name: 'Parallax split', cat: 'trend26', hot: true },
  { id: 'cardSwipe', name: 'Card swipe', cat: 'trend26', hot: true },
  { id: 'filmRoll', name: 'Film roll', cat: 'trend26', hot: true },
  { id: 'snapshot', name: 'Snapshot', cat: 'trend26', hot: true },
  { id: 'brushReveal', name: 'Brush stroke', cat: 'trend26', hot: true },
  { id: 'datamosh', name: 'Datamosh', cat: 'trend26', hot: true },
  { id: 'doubleExposure', name: 'Double exposure', cat: 'trend26', hot: true },
  { id: 'kaleido', name: 'Kaleidoscope', cat: 'trend26', hot: true },
  { id: 'ripple', name: 'Ripple', cat: 'trend26', hot: true },
  { id: 'starburst', name: 'Starburst', cat: 'trend26', hot: true },
  // AI morph: optical flow pairs up what's in both shots and slides one into the other (engine/morph.js);
  // best between similar shots (same person, a jump cut, matching shapes); unrelated shots dissolve
  { id: 'morphAI', name: 'AI morph', cat: 'morph', hot: true },
  { id: 'morphZoom', name: 'Zoom morph', cat: 'morph', hot: true },
  { id: 'morphSpin', name: 'Spin morph', cat: 'morph' },
  { id: 'morphLiquid', name: 'Liquid morph', cat: 'morph' },
  { id: 'morphDream', name: 'Dream morph', cat: 'morph' },
  { id: 'morphFlash', name: 'Flash morph', cat: 'morph', color: '#ffffff' },
  // AI cutout: the subject of the next shot (person, or the main object) is cut out by on-device AI,
  // moves in over this shot first, then the rest of the next shot appears behind it (engine/subjectCutout.js)
  { id: 'cutoutSlideLeft', name: 'Subject slide left', cat: 'cutout', hot: true },
  { id: 'cutoutSlideRight', name: 'Subject slide right', cat: 'cutout' },
  { id: 'cutoutSlideUp', name: 'Subject rise', cat: 'cutout' },
  { id: 'cutoutPop', name: 'Subject pop', cat: 'cutout', hot: true },
  { id: 'cutoutPullIn', name: 'Subject pull in', cat: 'cutout', hot: true },
  { id: 'cutoutDrop', name: 'Subject drop', cat: 'cutout' },
  { id: 'cutoutSticker', name: 'Sticker cutout', cat: 'cutout', hot: true, color: '#ffffff' },
  { id: 'cutoutStay', name: 'Subject stays', cat: 'cutout' },
  // motion tween: soft (little motion, long smooth blend) then high (big, fast motion with blur)
  { id: 'tweenSoftLeft', name: 'Soft drift left', cat: 'tween' },
  { id: 'tweenSoftRight', name: 'Soft drift right', cat: 'tween' },
  { id: 'tweenSoftUp', name: 'Soft drift up', cat: 'tween' },
  { id: 'tweenSoftDown', name: 'Soft drift down', cat: 'tween' },
  { id: 'tweenSoftZoomIn', name: 'Soft zoom in', cat: 'tween', hot: true },
  { id: 'tweenSoftZoomOut', name: 'Soft zoom out', cat: 'tween' },
  { id: 'tweenSoftRotate', name: 'Soft tilt', cat: 'tween' },
  { id: 'tweenSoftFloat', name: 'Soft float', cat: 'tween', hot: true },
  { id: 'tweenHighLeft', name: 'High push left', cat: 'tween', hot: true },
  { id: 'tweenHighRight', name: 'High push right', cat: 'tween' },
  { id: 'tweenHighUp', name: 'High push up', cat: 'tween' },
  { id: 'tweenHighDown', name: 'High push down', cat: 'tween' },
  { id: 'tweenHighZoomIn', name: 'High zoom in', cat: 'tween', hot: true },
  { id: 'tweenHighZoomOut', name: 'High zoom out', cat: 'tween' },
  { id: 'tweenHighSpin', name: 'High spin', cat: 'tween', hot: true },
  { id: 'tweenHighOrbit', name: 'Orbit', cat: 'tween' },
  { id: 'tweenHighElastic', name: 'Elastic snap', cat: 'tween', hot: true },
  // basic
  { id: 'dissolve', name: 'Dissolve', cat: 'basic' },
  { id: 'fade', name: 'Fade to black', cat: 'basic' },
  { id: 'fadeWhite', name: 'Fade to white', cat: 'basic' },
  { id: 'blur', name: 'Blur', cat: 'basic', hot: true },
  // slide & push
  { id: 'slideLeft', name: 'Slide left', cat: 'slide' },
  { id: 'slideRight', name: 'Slide right', cat: 'slide' },
  { id: 'slideUp', name: 'Slide up', cat: 'slide' },
  { id: 'slideDown', name: 'Slide down', cat: 'slide' },
  { id: 'push', name: 'Push left', cat: 'slide' },
  { id: 'pushRight', name: 'Push right', cat: 'slide' },
  { id: 'pushUp', name: 'Push up', cat: 'slide' },
  { id: 'pushDown', name: 'Push down', cat: 'slide' },
  { id: 'whipLeft', name: 'Whip pan left', cat: 'slide', hot: true },
  { id: 'whipRight', name: 'Whip pan right', cat: 'slide', hot: true },
  { id: 'swipeUp', name: 'Swipe up', cat: 'slide', hot: true },
  // wipe & shape
  { id: 'wipeLeft', name: 'Wipe left', cat: 'wipe' },
  { id: 'wipeRight', name: 'Wipe right', cat: 'wipe' },
  { id: 'wipeUp', name: 'Wipe up', cat: 'wipe' },
  { id: 'wipeDown', name: 'Wipe down', cat: 'wipe' },
  { id: 'circle', name: 'Circle open', cat: 'wipe' },
  { id: 'iris', name: 'Iris', cat: 'wipe' },
  { id: 'clockWipe', name: 'Clock wipe', cat: 'wipe' },
  { id: 'splitOpen', name: 'Split open', cat: 'wipe' },
  { id: 'blinds', name: 'Blinds', cat: 'wipe' },
  { id: 'diamond', name: 'Diamond', cat: 'wipe' },
  { id: 'heart', name: 'Heart', cat: 'wipe', hot: true },
  // zoom & spin
  { id: 'zoomIn', name: 'Zoom in', cat: 'zoom', hot: true },
  { id: 'zoomOut', name: 'Zoom out', cat: 'zoom' },
  { id: 'zoomPunch', name: 'Zoom punch', cat: 'zoom', hot: true },
  { id: 'spin', name: 'Spin', cat: 'zoom', hot: true },
  { id: 'roll', name: 'Roll', cat: 'zoom' },
  // 3d & motion
  { id: 'flip', name: 'Card flip', cat: 'motion' },
  { id: 'cube', name: 'Cube', cat: 'motion', hot: true },
  { id: 'stretch', name: 'Stretch', cat: 'motion' },
  { id: 'bounce', name: 'Bounce in', cat: 'motion' },
  { id: 'shake', name: 'Shake', cat: 'motion', hot: true },
  // glitch & retro
  { id: 'glitch', name: 'Glitch', cat: 'glitch', hot: true },
  { id: 'rgbSplit', name: 'RGB split', cat: 'glitch', hot: true },
  { id: 'pixelate', name: 'Pixelate', cat: 'glitch' },
  { id: 'vhs', name: 'VHS', cat: 'glitch' },
  { id: 'tvOff', name: 'TV switch', cat: 'glitch' },
  // light & flash
  { id: 'flashWhite', name: 'Flash', cat: 'light', hot: true },
  { id: 'strobe', name: 'Strobe', cat: 'light' },
  { id: 'lightLeak', name: 'Light leak', cat: 'light', hot: true },
  { id: 'filmBurn', name: 'Film burn', cat: 'light', hot: true },
  { id: 'shine', name: 'Shine sweep', cat: 'light', color: '#ffffff' },
  { id: 'rays', name: 'Light rays', cat: 'light', hot: true, color: '#fff1c4' },
  { id: 'flare', name: 'Lens flare', cat: 'light', hot: true },
  { id: 'leakPink', name: 'Light leak (pink)', cat: 'light' },
  { id: 'leakGold', name: 'Light leak (gold)', cat: 'light' },
  { id: 'glow', name: 'Glow', cat: 'light', color: '#ffffff' },
  { id: 'prism', name: 'Prism flash', cat: 'light' },
  { id: 'bokehFade', name: 'Bokeh', cat: 'light' },
  // seamless: the motion carries straight through the cut (mirrored edges fill the frame)
  { id: 'seamZoomIn', name: 'Zoom in (seamless)', cat: 'seamless', hot: true },
  { id: 'seamZoomOut', name: 'Zoom out (seamless)', cat: 'seamless', hot: true },
  { id: 'seamSpin', name: 'Spin (seamless)', cat: 'seamless', hot: true },
  { id: 'seamSlideLeft', name: 'Slide left (seamless)', cat: 'seamless' },
  { id: 'seamSlideRight', name: 'Slide right (seamless)', cat: 'seamless' },
  { id: 'seamSlideUp', name: 'Slide up (seamless)', cat: 'seamless' },
  { id: 'seamSlideDown', name: 'Slide down (seamless)', cat: 'seamless' },
  { id: 'swirl', name: 'Swirl zoom', cat: 'seamless', hot: true },
  // zoom & blur
  { id: 'zoomBlur', name: 'Zoom blur', cat: 'blur', hot: true },
  { id: 'zoomBlurOut', name: 'Zoom blur out', cat: 'blur' },
  { id: 'spinBlur', name: 'Spin blur', cat: 'blur' },
  { id: 'dreamBlur', name: 'Dream blur', cat: 'blur' },
  { id: 'focusPull', name: 'Focus pull', cat: 'blur' },
  // camera motion
  { id: 'camPanLeft', name: 'Camera pan left', cat: 'camera', hot: true },
  { id: 'camPanRight', name: 'Camera pan right', cat: 'camera' },
  { id: 'camTiltUp', name: 'Camera tilt up', cat: 'camera' },
  { id: 'camTiltDown', name: 'Camera tilt down', cat: 'camera' },
  { id: 'barrelRoll', name: 'Barrel roll', cat: 'camera', hot: true },
  { id: 'dolly', name: 'Dolly push', cat: 'camera' },
  { id: 'handheld', name: 'Handheld cut', cat: 'camera' },
  { id: 'motionTween', name: 'Motion tween', cat: 'camera', hot: true },
  { id: 'morph', name: 'Morph cut', cat: 'camera' },
  // ---- pack 2 (engine/transitionsPack2.js) ----
  // AI vision: the shot's own content (brightness, depth guess, edges) steers the transition
  { id: 'lumaReveal', name: 'Light-first reveal', cat: 'aiVision', hot: true, color: '#ffffff' },
  { id: 'shadowReveal', name: 'Shadow-first reveal', cat: 'aiVision' },
  { id: 'depthPop', name: 'Depth pop', cat: 'aiVision', hot: true },
  { id: 'colorPop', name: 'Colour splash', cat: 'aiVision', hot: true },
  { id: 'thermalScan', name: 'Thermal scan', cat: 'aiVision', color: '#ff5a1f' },
  { id: 'hologram', name: 'Hologram', cat: 'aiVision', hot: true, color: '#3df5ff' },
  { id: 'edgeSketch', name: 'Pencil sketch', cat: 'aiVision', hot: true },
  { id: 'neonEdges', name: 'Neon outline', cat: 'aiVision', hot: true, color: '#29f0ff' },
  // paper & print
  { id: 'paperTear', name: 'Paper tear', cat: 'paper', hot: true },
  { id: 'pageCurl', name: 'Page curl', cat: 'paper', hot: true },
  { id: 'origamiFold', name: 'Origami fold', cat: 'paper' },
  { id: 'crumple', name: 'Crumple & toss', cat: 'paper', hot: true },
  { id: 'comicHalftone', name: 'Comic halftone', cat: 'paper', color: '#151515' },
  { id: 'newsSpin', name: 'Newspaper spin', cat: 'paper' },
  // shatter & break
  { id: 'glassShatter', name: 'Glass shatter', cat: 'shatter', hot: true },
  { id: 'impactBurst', name: 'Impact burst', cat: 'shatter', hot: true },
  { id: 'puzzle', name: 'Jigsaw', cat: 'shatter' },
  { id: 'disintegrate', name: 'Disintegrate', cat: 'shatter', hot: true },
  { id: 'tileFlip', name: 'Tile flip', cat: 'shatter' },
  { id: 'blocksFall', name: 'Blocks fall', cat: 'shatter' },
  // ink & paint
  { id: 'inkBloom', name: 'Ink bloom', cat: 'ink', hot: true, color: '#0b0b14' },
  { id: 'watercolor', name: 'Watercolour bleed', cat: 'ink', color: '#4a3426' },
  { id: 'paintDrip', name: 'Paint drip', cat: 'ink' },
  { id: 'splatter', name: 'Paint splatter', cat: 'ink', hot: true },
  { id: 'smokeDissolve', name: 'Smoke', cat: 'ink', hot: true, color: '#dcdce1' },
  { id: 'twirl', name: 'Twirl', cat: 'ink' },
  { id: 'meltDown', name: 'Melt', cat: 'ink' },
  // fire, water & sky
  { id: 'burnAway', name: 'Burn away', cat: 'elements', hot: true, color: '#ff7a1a' },
  { id: 'floodRise', name: 'Flood', cat: 'elements', color: '#1f7ae0' },
  { id: 'lightning', name: 'Lightning strike', cat: 'elements', hot: true, color: '#cfe3ff' },
  { id: 'frostFreeze', name: 'Freeze', cat: 'elements', color: '#e3f6ff' },
  { id: 'cloudPass', name: 'Through the clouds', cat: 'elements' },
  { id: 'bubbles', name: 'Bubbles', cat: 'elements' },
  { id: 'eclipse', name: 'Eclipse', cat: 'elements', color: '#fff4dc' },
  // screens & pixels
  { id: 'pixelDissolve', name: '8-bit dissolve', cat: 'screens', hot: true },
  { id: 'pixelSort', name: 'Pixel sort', cat: 'screens', hot: true },
  { id: 'matrixRain', name: 'Code rain', cat: 'screens', color: '#36ff6a' },
  { id: 'asciiArt', name: 'ASCII', cat: 'screens' },
  { id: 'crtRoll', name: 'CRT roll', cat: 'screens' },
  { id: 'tvStatic', name: 'TV static', cat: 'screens' },
  // geometric
  { id: 'hexReveal', name: 'Honeycomb', cat: 'geo', hot: true, color: '#ffffff' },
  { id: 'spiralWipe', name: 'Spiral', cat: 'geo', color: '#ffffff' },
  { id: 'fanReveal', name: 'Fan', cat: 'geo' },
  { id: 'checkerboard', name: 'Checkerboard', cat: 'geo' },
  { id: 'zigzag', name: 'Zig-zag stripe', cat: 'geo', hot: true, color: '#ffd60a' },
  { id: 'targetRings', name: 'Target rings', cat: 'geo' },
  // social & UI
  { id: 'appSwitch', name: 'App switcher', cat: 'social', hot: true },
  { id: 'glassCard', name: 'Frosted glass sheet', cat: 'social' },
  { id: 'splitScreen', name: 'Split screen', cat: 'social', hot: true, color: '#ffffff' },
  { id: 'pipExpand', name: 'Picture-in-picture', cat: 'social' },
  // ---- shake pack (engine/transitionsShake.js): hits on the cut, then settles ----
  { id: 'shakeCamera', name: 'Camera shake', cat: 'shake', hot: true },
  { id: 'shakeZoom', name: 'Zoom shake', cat: 'shake', hot: true },
  { id: 'shakeTremble', name: 'Tremble zoom', cat: 'shake' },
  { id: 'shakeWhip', name: 'Whip shake', cat: 'shake', hot: true },
  { id: 'shakeRgb', name: 'RGB shake', cat: 'shake', hot: true },
  { id: 'shakeEarthquake', name: 'Earthquake', cat: 'shake' },
  { id: 'shakeImpact', name: 'Impact bump', cat: 'shake', hot: true },
  { id: 'shakeBlur', name: 'Blur shake', cat: 'shake' },
];

/** Defaults for a transition's options (stored on the transition: { type, duration, ...options }). */
export const TRANSITION_DEFAULTS = { ease: 'auto', intensity: 1, direction: 'normal', at: 0.5, color: null };
/** Speed curves for a transition's progress. 'auto' keeps the transition's own feel. */
export const TRANSITION_EASES = [['auto', 'Auto'], ['linear', 'Linear'], ['easeIn', 'Ease in'], ['easeOut', 'Ease out'], ['smooth', 'Smooth'], ['snap', 'Snap']];
/** Transitions that use a colour (fade to colour, flashes, glows). */
export const transitionColor = (type) => ({ fade: '#000000', fadeWhite: '#ffffff', flashWhite: '#ffffff', strobe: '#ffffff' }[type] || TRANSITIONS.find((x) => x.id === type)?.color || null);

/**
 * Where a cut transition plays: `at` is the share of it before the cut
 * (0 = starts at the cut, 0.5 = centred on it, 1 = ends at the cut), as in Premiere.
 */
export function transitionWindow(cutTime, tr) {
  const at = Number.isFinite(tr?.at) ? Math.max(0, Math.min(1, tr.at)) : 0.5;
  const from = cutTime - tr.duration * at;
  return { from, to: from + tr.duration, at };
}

export const TEXT_ANIMS = {
  in: [['none', 'None'], ['fade', 'Fade'], ['slideUp', 'Slide up'], ['slideDown', 'Slide down'], ['slideLeft', 'Slide left'], ['slideRight', 'Slide right'], ['pop', 'Pop'], ['bounce', 'Bounce'], ['typewriter', 'Typewriter'], ['blur', 'Blur in'], ['rotate', 'Rotate in'], ['letters', 'Letter by letter'],
    ['wordPop', 'Word pop'], ['wordRise', 'Word rise'], ['lineSlide', 'Line slide'], ['boxReveal', 'Box reveal'], ['highlight', 'Highlight sweep'], ['softBlur', 'Soft blur by word'], ['wordBounce', 'Bounce by word'], ['splitUpDown', 'Split up / down']],
  out: [['none', 'None'], ['fade', 'Fade'], ['slideUp', 'Slide up'], ['slideDown', 'Slide down'], ['slideLeft', 'Slide left'], ['slideRight', 'Slide right'], ['pop', 'Shrink'], ['typewriter', 'Erase'], ['blur', 'Blur out']],
  loop: [['none', 'None'], ['pulse', 'Pulse'], ['wave', 'Wave'], ['shake', 'Shake'], ['float', 'Float'], ['flicker', 'Flicker'], ['swing', 'Swing'], ['rainbow', 'Rainbow']],
};

/** In animations that go piece by piece, and the piece each one uses unless anim.inUnit says otherwise. */
export const TEXT_UNIT_ANIMS = {
  letters: 'letter', typewriter: 'letter', wordPop: 'word', wordRise: 'word', lineSlide: 'line', boxReveal: 'line',
  highlight: 'word', softBlur: 'word', wordBounce: 'word', splitUpDown: 'word',
};
export const TEXT_UNITS = ['letter', 'word', 'line'];

/** Text background shapes and how they appear (text.bgMode, text.bgAnim). */
export const TEXT_BG_MODES = [['block', 'Block'], ['fit', 'Fit lines'], ['bars', 'Line bars'], ['words', 'Word boxes'], ['underline', 'Underline']];
export const TEXT_BG_ANIMS = [['none', 'None'], ['grow', 'Grow'], ['fade', 'Fade'], ['pop', 'Pop'], ['follow', 'Follow text']];

export const STICKER_ANIMS = [['none', 'None'], ['bounce', 'Bounce'], ['spin', 'Spin'], ['pulse', 'Pulse'], ['float', 'Float'], ['shake', 'Shake'], ['wiggle', 'Wiggle'], ['pop', 'Pop in']];

export const EMOJIS = '😂 🤣 😍 🥰 😎 🤩 🥳 😭 😱 🤯 😡 🤔 🙄 😴 🤑 😇 🤡 👻 💀 👽 🤖 💩 🔥 ✨ 💯 ❤️ 💔 💥 💫 ⭐ 🌟 ⚡ 🎉 🎊 🎁 🏆 🥇 👑 💎 💰 💸 📈 📉 🚀 🎯 🎬 🎥 📸 🎤 🎧 🎵 🎶 👀 👍 👎 👏 🙌 🙏 💪 🤝 ✌️ 🤞 👉 👈 👆 👇 ✅ ❌ ⚠️ ❓ ❗ 💡 🔔 📌 🌈 ☀️ 🌙 ☕ 🍕 🍔 🎂'.split(' ');

export const SHAPES = [
  ['rect', 'Rectangle'], ['roundRect', 'Rounded'], ['circle', 'Circle'], ['triangle', 'Triangle'], ['star', 'Star'],
  ['heart', 'Heart'], ['arrow', 'Arrow'], ['line', 'Line'], ['speech', 'Speech bubble'], ['burst', 'Burst'],
];

export const SOCIAL = [
  ['subscribe', 'Subscribe button'], ['like', 'Like'], ['comment', 'Comment'], ['share', 'Share'], ['bell', 'Notification bell'], ['follow', 'Follow'],
];

/** Generated overlays (drawn procedurally, usually with a screen blend). */
export const OVERLAYS = [
  { id: 'lightLeak', name: 'Light leak (warm)', blend: 'screen' },
  { id: 'leakPink', name: 'Light leak (pink)', blend: 'screen' },
  { id: 'dust', name: 'Dust & scratches', blend: 'screen' },
  { id: 'bokeh', name: 'Bokeh', blend: 'screen' },
  { id: 'snow', name: 'Snow', blend: 'normal' },
  { id: 'film', name: 'Film frame', blend: 'normal' },
  { id: 'frame', name: 'Rounded frame', blend: 'normal' },
  { id: 'viewfinder', name: 'Camera REC', blend: 'normal' },
  { id: 'letterbox', name: 'Cinema bars', blend: 'normal' },
];

/** Built-in sound effects, synthesised so no files have to be shipped. */
export const SOUND_EFFECTS = [
  ['whoosh', 'Whoosh'], ['pop', 'Pop'], ['ding', 'Ding'], ['click', 'Click'], ['boom', 'Boom'], ['riser', 'Riser'],
  ['swoosh', 'Swoosh down'], ['notification', 'Notification'], ['typing', 'Typing'], ['heartbeat', 'Heartbeat'], ['camera', 'Camera shutter'], ['glitch', 'Glitch'],
];
/** Built-in music beds, also synthesised (loopable). */
export const MUSIC = [
  ['lofi', 'Lo-fi chill', 80], ['upbeat', 'Upbeat pop', 120], ['cinematic', 'Cinematic pad', 70], ['trap', 'Trap beat', 140], ['corporate', 'Corporate', 110], ['ambient', 'Ambient drone', 60],
];

/** What the built-in sounds are for, and how long an effect is (seconds). */
export const SOUND_ABOUT = {
  whoosh: [1.2, 'air rushing past, rising: a transition, something flying in'], swoosh: [1, 'air rushing past, falling: something leaving, a fast cut'],
  pop: [0.3, 'short and friendly: an icon, sticker or bubble appears'], ding: [1.6, 'a clear bell: a correct answer, a point made'],
  click: [0.15, 'a mouse or button click'], boom: [2.2, 'a deep hit: a big title, a reveal, a hard cut'],
  riser: [3.2, 'tension growing to its end: before a reveal or drop'], notification: [0.8, 'two rising notes: a phone message, an alert'],
  typing: [2, 'keyboard typing: text being written'], heartbeat: [2, 'suspense'], camera: [0.5, 'a photo is taken: stills, freeze frames'], glitch: [1, 'digital noise: tech, errors, glitch transitions'],
};
export const MUSIC_ABOUT = {
  lofi: 'soft and relaxed: vlogs, study, talking', upbeat: 'happy, driving beat: launches, travel, ads', cinematic: 'slow pads without drums: stories, drama, landscapes',
  trap: 'hard beat, deep bass: sport, fashion, gaming', corporate: 'bright and tidy: product, business, tutorials', ambient: 'a calm bed without beat: under a voice, nature, wellness',
};

export const VOICE_EFFECTS = [
  ['none', 'None'], ['chipmunk', 'Chipmunk'], ['deep', 'Deep'], ['robot', 'Robot'], ['echo', 'Echo'], ['radio', 'Radio'], ['telephone', 'Telephone'], ['megaphone', 'Megaphone'], ['cave', 'Cave reverb'],
];

export const SUBTITLE_PRESETS = [
  { id: 'classic', name: 'Classic' },
  { id: 'boxed', name: 'Boxed' },
  { id: 'word', name: 'Word highlight' },
  { id: 'karaoke', name: 'Karaoke' },
  { id: 'pop', name: 'One word pop' },
  { id: 'bold', name: 'Bold reel' },
];

export const FONT_FAMILIES = [
  'Montserrat', 'Poppins', 'Inter', 'Anton', 'Bebas Neue', 'Bangers', 'Archivo Black', 'Alfa Slab One', 'Playfair Display',
  'Luckiest Guy', 'Great Vibes', 'Dancing Script', 'Oswald', 'Outfit', 'Nunito', 'Fredoka', 'DM Serif Display', 'Plus Jakarta Sans',
  'Inter Tight', 'Hind', 'Mukta', 'Noto Sans Devanagari', 'Allura', 'Alex Brush', 'Khand', 'Anek Devanagari',
];
