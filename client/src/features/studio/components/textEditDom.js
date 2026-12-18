/*
 * The on-canvas text editor is a contenteditable box with one <div> per line (so CSS can show
 * paragraph spacing, indents and list markers the way the renderer draws them). These turn the
 * text into that DOM and back.
 */

/** Fill `root` with one <div> per line ('' -> <div><br></div>, which browsers keep editable). */
export function writeLines(root, text) {
  root.replaceChildren(...String(text).split('\n').map((line) => {
    const d = document.createElement('div');
    if (line) d.textContent = line;
    else d.appendChild(document.createElement('br'));
    return d;
  }));
  markEmpty(root);
}

/**
 * The plain text of the editor: block elements (div, p) and <br>s are line breaks; a <br> that is
 * the last thing in a block is only the browser's placeholder for an empty line.
 */
export function readLines(root) {
  const out = [];
  let cur = null; // the line being read, null when none is open
  const end = () => {
    out.push(cur ?? '');
    cur = null;
  };
  const walk = (el) => {
    const kids = [...el.childNodes];
    kids.forEach((n, i) => {
      if (n.nodeType === 3) {
        cur = (cur ?? '') + n.nodeValue.replace(/\u200b/g, '');
        return;
      }
      if (n.nodeName === 'BR') {
        if (el !== root && i === kids.length - 1) cur ??= '';
        else end();
        return;
      }
      if (n.nodeName === 'DIV' || n.nodeName === 'P') {
        if (cur) end();
        cur ??= '';
        walk(n);
        if (cur !== null) end();
        return;
      }
      walk(n);
    });
  };
  walk(root);
  if (cur !== null) end();
  return out.join('\n');
}

/** Lines with nothing on them get no list marker (as in the renderer): data-empty. */
export function markEmpty(root) {
  for (const el of root.children) {
    const empty = !el.textContent.trim();
    if (empty) el.setAttribute('data-empty', '');
    else el.removeAttribute('data-empty');
  }
}
