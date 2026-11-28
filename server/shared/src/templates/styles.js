// Building blocks for template styles. Spread them into a template's `style` so the file
// reads like the design ("glow, outline, two lines low on screen") instead of raw numbers.
//
// What the renderer can actually draw, and which block asks for it:
//   glow          glow(color, blur)          blurred halo, no outline
//   hard shadow   hardShadow(color, x, y)    crisp offset copy behind the text
//   soft shadow   softShadow                 the gentle default drop shadow
//   outline       outline(color, width)      stroke around every letter
//   line strip    lineBox(color, opacity)    a bar behind each line
//
// Word highlights are plain style fields, not helpers:
//   highlightMode 'word-swap'  spoken word changes to highlightColor
//   highlightMode 'karaoke'    words stay filled once they have been sung
//   highlightMode 'box'        a pill in highlightColor behind the spoken word
//   highlightMode 'scale'      spoken word grows a little
//   wordReveal: true           words only appear once they are spoken

export const glow = (color, blur = 12) => ({
  shadowColor: color,
  shadowBlur: blur,
  shadowOffsetX: 0,
  shadowOffsetY: 0,
  outlineWidth: 0,
});

export const hardShadow = (color, x, y) => ({
  shadowColor: color,
  shadowBlur: 0,
  shadowOffsetX: x,
  shadowOffsetY: y,
});

export const softShadow = { shadowColor: '#000000', shadowBlur: 8, shadowOffsetX: 0, shadowOffsetY: 3 };

export const noShadow = { shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0 };

export const outline = (color, width) => ({ outlineColor: color, outlineWidth: width });

export const lineBox = (color, opacity = 0.75) => ({ boxColor: color, boxOpacity: opacity });

// How captions are chunked and where they sit. `y` is the vertical centre in % of the frame
// (50 = middle, ~70 = lower third, ~80 = subtitle height).
export const layout = ({ words, lines, chars, y }) => ({
  maxWordsPerLine: words,
  maxLines: lines,
  maxCharsPerLine: chars,
  positionY: y,
});
