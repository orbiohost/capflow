import { badRequest } from './errors.js';

// Style and transcript come from the browser and are later read by the Python worker,
// so we keep them small and predictable.

const MAX_STYLE_KEYS = 80;
const MAX_STYLE_STRING = 120;
const MAX_SEGMENTS = 5000;
const MAX_WORDS_PER_SEGMENT = 400;
const MAX_WORD_LENGTH = 200;
const MAX_TEXT_LENGTH = 4000;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isTime = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 86400;

function parse(input, label) {
  if (typeof input !== 'string') return input;
  try {
    return JSON.parse(input);
  } catch {
    throw badRequest(`Invalid ${label}`);
  }
}

export function validateStyle(input) {
  const style = parse(input, 'caption style');
  if (!isObject(style)) throw badRequest('Invalid caption style');

  const entries = Object.entries(style);
  if (entries.length > MAX_STYLE_KEYS) throw badRequest('Invalid caption style');

  for (const [key, value] of entries) {
    const ok =
      typeof value === 'boolean' ||
      (typeof value === 'number' && Number.isFinite(value)) ||
      (typeof value === 'string' && value.length <= MAX_STYLE_STRING && !CONTROL_CHARS.test(value));
    if (!ok || key.length > 64) throw badRequest(`Invalid caption style value: ${key.slice(0, 64)}`);
  }
  return style;
}

function validWord(w) {
  return isObject(w) && typeof w.word === 'string' && w.word.length <= MAX_WORD_LENGTH && isTime(w.start) && isTime(w.end);
}

function validSegment(s) {
  return (
    isObject(s) &&
    isTime(s.start) &&
    isTime(s.end) &&
    (s.text === undefined || (typeof s.text === 'string' && s.text.length <= MAX_TEXT_LENGTH)) &&
    Array.isArray(s.words) &&
    s.words.length <= MAX_WORDS_PER_SEGMENT &&
    s.words.every(validWord)
  );
}

export function validateTranscript(input) {
  const transcript = parse(input, 'transcript');
  if (!isObject(transcript) || !Array.isArray(transcript.segments)) throw badRequest('Invalid transcript');
  if (transcript.segments.length > MAX_SEGMENTS) throw badRequest('Transcript is too long');
  if (!transcript.segments.every(validSegment)) throw badRequest('Invalid transcript segment');
  return transcript;
}

// "auto", "en", "hi", "hinglish", "pt-BR" ...
export function cleanLanguage(value, fallback = 'auto') {
  if (value === undefined || value === null || value === '') return fallback;
  const lang = String(value).trim();
  if (!/^[a-zA-Z]{2,10}(-[a-zA-Z]{2,4})?$/.test(lang)) throw badRequest('Invalid language');
  return lang;
}

export function cleanTitle(value, fallback = 'Untitled Video') {
  // eslint-disable-next-line no-control-regex
  const title = String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 100);
  return title || fallback;
}
