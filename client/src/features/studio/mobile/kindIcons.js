/* An icon per clip kind, for the phone layer list. */
import { AudioLines, Box, Camera, Circle, Film, Image as ImageIcon, Layers, Lightbulb, Palette, Shapes, Smile, Sparkles, BoxSelect, Type, Wand2 } from 'lucide-react';

export const KIND_ICONS = {
  video: Film, image: ImageIcon, gif: ImageIcon, audio: AudioLines, text: Type, shape: Shapes, sticker: Smile,
  motion: Sparkles, lottie: Sparkles, overlay: Wand2, color: Palette, compound: Layers, placeholder: BoxSelect,
  null: Circle, camera: Camera, light: Lightbulb, model: Box, adjustment: Wand2,
};
