// Vorrat: was zu Hause ist. Bisher nur der Platz dafür, gefüllt wird er in den nächsten Bauschritten.
import { register, html, icon } from './core.js';
import { openAdd } from './list.js';

register('stock', el => {
  el.append(html(`<div class="empty">${icon('stock', 34)}<p>Noch leer. Bald steht hier, was ihr zu Hause habt.</p></div>`));
  return { title: 'Vorrat' };
}, { icon: 'plus', label: 'Auf die Liste', fn: () => openAdd() });
