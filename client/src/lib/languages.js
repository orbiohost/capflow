export const LANGUAGE_LABELS = {
  hi: '🇮🇳 Hindi',
  hinglish: '🔤 Hinglish',
  en: '🇬🇧 English',
  auto: '🌐 Auto Detect',
};

export function getLanguageLabel(language) {
  return LANGUAGE_LABELS[language?.toLowerCase()] ?? (language ? language.toUpperCase() : '🌐 Auto');
}
