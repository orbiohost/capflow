// The studio's style sheets, in cascade order: each file overrides the ones before it, and
// ui-kit/tokens.css holds the palette and sizes. The routes import this module before any studio
// component, so the bundler emits the sheets in this order (a component that imports
// ui-kit/index.js first would otherwise pull tokens.css ahead of studio.css).
import './studio.css';
import './advanced/advanced.css';
import './ui-kit/tokens.css';
import './ui-kit/ui-kit.css';
import './shell/shell.css';
