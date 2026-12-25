// For server pages: which new parts of the app the visitors may know about.
// The AI Editor is announced when the admin turns it on (Admin -> AI Editor), without a new deploy:
// pages that ask are made again every five minutes.
const API = process.env.API_URL || 'http://localhost:4000';

/** Whether the AI Editor is open to everyone. When the API can't be asked: no. */
export async function aiEditorOn() {
  try {
    const res = await fetch(`${API}/api/site`, { next: { revalidate: 300 }, signal: AbortSignal.timeout(4000) });
    return res.ok && (await res.json()).site?.aiEditor === true;
  } catch {
    return false;
  }
}
