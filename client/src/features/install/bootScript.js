// Inline in <head> (app/layout.jsx), before any React code: catches `beforeinstallprompt` if the
// browser fires it before hydration (pwa.js picks it up), and marks the installed app window so
// the CSS in globals.css (.app-standalone) applies before the first paint.
export const PWA_BOOT_SCRIPT = `(function(){try{
window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__capflowInstallPrompt=e;});
var s=window.navigator.standalone===true||['standalone','window-controls-overlay','minimal-ui','fullscreen'].some(function(m){return matchMedia('(display-mode: '+m+')').matches;});
if(s)document.documentElement.classList.add('app-standalone');
}catch(e){}})();`;
