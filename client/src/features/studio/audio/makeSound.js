/*
 * One way to make every kind of sound the editor can make by itself: effects, music, code. For the
 * Sound panel and for an AI assistant (agent/sound.js), so both get the same sound at the same level.
 *   { tool: 'sfx', sound } | { tool: 'music', style, bpm, seconds } | { tool: 'code', code, duration, seed, role }
 */
import { level } from '@framity/shared/studio/loudnessMeter';
import { SOUND_EFFECTS } from '../engine/catalog';
import { synthMusic } from '../engine/audio';

export const roleOf = (made) => (made.tool === 'sfx' ? 'sfx' : made.tool === 'music' ? 'music' : made.tool === 'voice' ? 'voice' : made.role || 'sfx');

async function builtIn(id) {
  const { makeEffect } = await import('@framity/shared/studio/sfxSounds');
  await new Promise((r) => { setTimeout(r); }); // the busy mark is drawn first: the long ones take a moment
  const { channels, rate } = makeEffect(id);
  const buffer = new AudioBuffer({ numberOfChannels: 2, length: channels[0].length, sampleRate: rate });
  channels.forEach((c, i) => buffer.copyToChannel(c, i));
  return buffer;
}

/** { buffer, peakAt }: an AudioBuffer at the loudness of its type, and the moment it is loudest (or its hit). */
export async function makeSound(made) {
  let buffer;
  if (made.tool === 'sfx') buffer = await builtIn(made.sound);
  else if (made.tool === 'music') buffer = await synthMusic(made.style, made.bpm, made.seconds);
  else if (made.tool === 'code') buffer = await (await import('./codeSound')).codeSound(made.code, made);
  else throw new Error(`Unknown sound ${made.tool}`);
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  const { peakAt } = level(channels, buffer.sampleRate, roleOf(made));
  const hitAt = made.tool === 'sfx' ? SOUND_EFFECTS.find((s) => s.id === made.sound)?.hitAt : undefined;
  return { buffer, peakAt: hitAt ?? peakAt };
}
