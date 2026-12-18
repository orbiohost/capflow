/*
 * Is this page the hidden editor on the server (HiddenEditor.jsx)? It works for an AI assistant
 * while the user's editor is closed, so it leaves out what belongs to a person's device: proxies,
 * and checking which files this browser can play.
 */
let hidden = false;
export const isHidden = () => hidden;
export const setHidden = () => (hidden = true);
