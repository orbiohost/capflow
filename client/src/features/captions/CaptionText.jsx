import { Fragment } from 'react';
import {
  CAPTION_FONTS,
  captionFontStack,
  captionFontWeight,
  containsDevanagari,
  effectiveCaptionFont,
  fontLineHeight,
  getContrastTextColor,
} from '@capflow/shared';
import './captions.css';

/** "#RRGGBB" + opacity 0-1 -> "#RRGGBBAA" */
function hexWithOpacity(hex, opacity) {
  const alpha = Math.round(Math.max(0, Math.min(1, opacity)) * 255);
  return `${hex}${alpha.toString(16).padStart(2, '0')}`;
}

/**
 * Draws one caption exactly like the burned-in render. Used by the editor preview, the
 * template gallery, the editor's template cards and the landing page, so every place a
 * template is shown matches what the export draws.
 *
 * Every rule here mirrors the renderer (server/worker/capflow_worker/captions/ass.py):
 * same font files, same line height, same spacing, outline, shadow and boxes.
 * `scale` = displayed frame height / 1920 (styles are authored for a 1080x1920 frame).
 * Positioned absolutely inside its (relative) frame at style.positionX / positionY.
 */
export function CaptionText({ style, caption, activeWordIndex, lines, scale, className = '', ...props }) {
  if (!caption) return null;

  const family = effectiveCaptionFont(style.fontFamily, caption.text);
  const weight = captionFontWeight(style.fontFamily, style.fontWeight);
  const isHindi = containsDevanagari(caption.text);
  const fontSize = style.fontSize * scale;
  const hasLineBox = style.boxOpacity > 0.05;
  const usesBox = hasLineBox || style.highlightMode === 'box';
  const boxPadding = Math.max(scale < 0.3 ? 1 : 4, Math.round(style.boxPaddingY * scale));

  return (
    <div
      {...props}
      className={`caption-text ${className}`.trim()}
      style={{
        top: `${style.positionY}%`,
        left: `${style.positionX}%`,
        fontFamily: captionFontStack(style.fontFamily),
        fontSize: `${fontSize}px`,
        fontWeight: weight, // picks the bundled file for that weight (see CaptionFontFaces)
        // never fake bold (every weight is a real file), but do slant fonts that have no
        // italic file: libass does the same for "italic", so preview and export match
        fontSynthesis: 'style',
        fontStyle: style.italic ? 'italic' : 'normal',
        lineHeight: fontLineHeight(family, weight), // libass spaces lines by the font's full line height
        letterSpacing: isHindi ? 0 : `${style.letterSpacing * scale}px`, // Hindi is rendered with sp0
        whiteSpace: 'pre', // lines are broken explicitly, never auto-wrapped (WrapStyle 2)
        textAlign: style.alignment,
        ...(usesBox ? {} : textEffects(style, scale)),
      }}
    >
      {lines.map((line, lineIndex) => (
        <div key={lineIndex}>
          <span style={hasLineBox ? boxStyle(hexWithOpacity(style.boxColor, style.boxOpacity), boxPadding) : undefined}>
            {line.map((wordIndex, position) => (
              <Fragment key={wordIndex}>
                {position > 0 && ' '}
                <CaptionWord
                  text={caption.words[wordIndex].word}
                  style={style}
                  boxPadding={boxPadding}
                  isActive={wordIndex === activeWordIndex}
                  // Karaoke keeps words highlighted once they have been sung
                  isSung={style.highlightMode === 'karaoke' && activeWordIndex >= 0 && wordIndex < activeWordIndex}
                  // Word reveal (and typewriter) only shows words that have been spoken
                  isHidden={
                    (style.wordReveal || style.animation === 'typewriter') &&
                    activeWordIndex >= 0 &&
                    wordIndex > activeWordIndex
                  }
                />
              </Fragment>
            ))}
          </span>
        </div>
      ))}
    </div>
  );
}

function CaptionWord({ text, style, boxPadding, isActive, isSung, isHidden }) {
  const isBox = isActive && style.highlightMode === 'box';
  const animationClass = isActive && style.animation !== 'none' ? `caption-anim-${style.animation}` : '';

  let color = style.textColor;
  if (isBox) color = getContrastTextColor(style.highlightColor);
  else if ((isActive || isSung) && style.highlightMode !== 'none') color = style.highlightColor;

  const css = {
    color,
    visibility: isHidden ? 'hidden' : 'visible',
    // "scale" mode grows the spoken word to 115% around its own centre; neighbours stay put
    scale: isActive && style.highlightMode === 'scale' ? '1.15' : undefined,
    ...(isBox ? boxStyle(style.highlightColor, boxPadding) : {}),
  };

  return (
    <span className={['caption-word', isBox && 'caption-box', animationClass].filter(Boolean).join(' ')} style={css}>
      {text}
    </span>
  );
}

/**
 * The renderer draws boxes as square rectangles: one line tall, padded left and right,
 * without moving the text. The negative margin cancels the padding so layout is unchanged.
 */
function boxStyle(color, padding) {
  return {
    display: 'inline-block',
    backgroundColor: color,
    padding: `0 ${padding}px`,
    margin: `0 -${padding}px`,
  };
}

/** Outline and shadow, matching how the renderer draws them. */
export function textEffects(style, scale) {
  const effects = { paintOrder: 'stroke fill' };

  if (style.outlineWidth > 0) {
    // CSS strokes are centred on the glyph edge and half is hidden under the fill,
    // so double the width to get libass's outside border of `outlineWidth`
    effects.WebkitTextStroke = `${style.outlineWidth * scale * 2}px ${style.outlineColor}`;
  }

  const x = Math.round(style.shadowOffsetX * scale);
  const y = Math.round(style.shadowOffsetY * scale);
  if (x === 0 && y === 0 && style.shadowBlur > 0 && style.outlineWidth === 0) {
    // Renderer: a blurred border in the shadow colour reads as a glow
    const glow = Math.max(1, Math.round((style.shadowBlur / 3) * scale));
    const color = hexWithOpacity(style.shadowColor, 0.62);
    effects.textShadow = `0 0 ${glow}px ${color}, 0 0 ${glow * 2}px ${color}`;
  } else if (style.shadowBlur > 0 || x !== 0 || y !== 0) {
    // Renderer: a hard drop shadow at 80% opacity
    effects.textShadow = `${x}px ${y}px 0 ${hexWithOpacity(style.shadowColor, 0.8)}`;
  }

  return effects;
}

/**
 * @font-face rules that load the renderer's own font files into the browser. A family with
 * several weights gets one rule per file; a single-file family covers every weight, so the
 * browser never fakes one. Only the faces a caption actually uses get downloaded.
 */
export function CaptionFontFaces() {
  const rule = (family, file, weight) =>
    `@font-face{font-family:"CapFlow ${family}";src:url("/api/fonts/${file}") format("truetype");` +
    `font-weight:${weight};font-style:normal;font-display:block;}`;
  const css = Object.entries(CAPTION_FONTS)
    .flatMap(([family, font]) =>
      font.weights
        ? Object.entries(font.weights).map(([weight, face]) => rule(family, face.file, weight))
        : [rule(family, font.file, '100 900')],
    )
    .join('\n');
  return <style dangerouslySetInnerHTML={{ __html: css }} />;
}
