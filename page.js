// Script for the About, Accessibility and Privacy pages.
import { setUpTheme } from './lib/theme.mjs';

setUpTheme(document.getElementById('theme-toggle'), message => {
    document.getElementById('announcer').textContent = message;
});
