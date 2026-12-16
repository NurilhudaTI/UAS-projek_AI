// Titik masuk aplikasi: pengikatan UI, navigasi tab, panel geser, dan pintasan keyboard.
import { S, on, undo, redo, cl } from './state.js';
import { addMedia, loop, toggle, seek } from './player.js';
import { initTimeline, renderAll, renderTL, split, del, closeGaps, addText } from './timeline.js';
import { silence, scenes, enhance, ask, initAIStatus, updateModeSummary } from './ai.js';
import { exportVideo } from './export.js';

const $ = (selector) => document.querySelector(selector);
const click = (selector, handler) => $(selector).addEventListener('click', handler);

on(renderAll);
initTimeline();
renderAll();
initAIStatus();
loop();

click('#imp', () => $('#file').click());
$('#file').onchange = async (e) => {
  for (const file of e.target.files) await addMedia(file);
  e.target.value = '';
};

click('#undo', undo);
click('#redo', redo);
click('#rew', () => seek(0));
click('#pp', toggle);
click('#split', () => split());
click('#del', () => del());
click('#gap', () => closeGaps());
click('#txt', () => addText($('#ttx').value.trim()));

click('#sil', () => silence());
click('#scn', () => scenes());
click('#enh', () => enhance());
click('#ask', () => ask($('#q').value.trim()));
click('#exp', () => exportVideo($('#fmt').value));
$('#ai-mode').addEventListener('change', updateModeSummary);

$('#q').addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.key === 'Enter') {
    e.preventDefault();
    ask($('#q').value.trim());
  }
});

document.querySelectorAll('#tabs button').forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll('#tabs button, .tab').forEach((el) => el.classList.remove('on'));
    btn.classList.add('on');
    $('#t-' + btn.dataset.tab).classList.add('on');
  };
});

function setupResizer(id, prop, axis, min, max, invert) {
  const gutter = $(id);
  gutter.onpointerdown = (e) => {
    gutter.setPointerCapture(e.pointerId);
    gutter.classList.add('on');
    const startPos = e[axis];
    const startVal = parseFloat(getComputedStyle(document.body).getPropertyValue(prop));
    gutter.onpointermove = (ev) =>
      document.body.style.setProperty(prop, cl(startVal + (ev[axis] - startPos) * (invert ? -1 : 1), min, max) + 'px');
    gutter.onpointerup = () => {
      gutter.onpointermove = null;
      gutter.classList.remove('on');
    };
  };
}

setupResizer('#g1', '--lw', 'clientX', 200, 600, false);
setupResizer('#g2', '--rw', 'clientX', 200, 600, true);
setupResizer('#g3', '--th', 'clientY', 150, Math.max(300, innerHeight - 250), true);

$('#sc').addEventListener(
  'wheel',
  (e) => {
    if (e.ctrlKey) {
      e.preventDefault();
      S.zoom = cl(S.zoom * (e.deltaY < 0 ? 1.15 : 0.87), 20, 200);
      $('#zm').value = S.zoom;
      renderTL();
    }
  },
  { passive: false }
);

addEventListener('keydown', (e) => {
  if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || e.target.isContentEditable) return;
  if (e.code === 'Space') {
    e.preventDefault();
    toggle();
  } else if (e.key === 's') {
    split();
  } else if (e.key === 'Delete') {
    del();
  } else if (e.ctrlKey && e.key === 'z') {
    e.preventDefault();
    undo();
  } else if (e.ctrlKey && e.key === 'y') {
    e.preventDefault();
    redo();
  }
});
