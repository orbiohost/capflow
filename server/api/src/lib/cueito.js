// Cueito (https://cueito.com/docs), as the API uses it. Transcription itself runs in the worker
// (server/worker/framity_worker/cueito.py). The key stays on the server.
export const DEFAULT_SPEECH_MODEL = 'wapi-core';

/** `wapi-v1` was renamed by Cueito: settings saved with the old name mean the new one. Same rule in the worker's config.py. */
export const currentModel = (name) => (name === 'wapi-v1' ? DEFAULT_SPEECH_MODEL : name);

export const cueitoKey = () => process.env.CUEITO_API_KEY?.trim() || '';
export const cueitoUrl = () => (process.env.CUEITO_BASE_URL?.trim() || 'https://api.cueito.com/v1').replace(/\/+$/, '');
export const defaultSpeechModel = () => currentModel(process.env.CUEITO_MODEL?.trim() || DEFAULT_SPEECH_MODEL);

/**
 * Does Cueito take our key and this model? Free, nothing is transcribed.
 * { model, ok, error }: error is for the admin page.
 */
export async function checkCueito(model = defaultSpeechModel()) {
  if (!cueitoKey()) return { model, ok: false, error: 'CUEITO_API_KEY is not set in server/.env' };
  try {
    const res = await fetch(`${cueitoUrl()}/models/${encodeURIComponent(model)}`, { headers: { Authorization: `Bearer ${cueitoKey()}` }, signal: AbortSignal.timeout(6000) });
    if (res.ok) return { model, ok: true, error: null };
    const { error } = await res.json().catch(() => ({}));
    return { model, ok: false, error: String(error?.message || `Cueito answered ${res.status}`).slice(0, 300) };
  } catch (err) {
    return { model, ok: false, error: err.name === 'TimeoutError' ? 'Cueito did not answer in time' : 'Cueito could not be reached' };
  }
}
