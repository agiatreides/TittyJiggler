import { DEFAULTS } from './surface.js';

const GROUPS = [
  { name: 'Shape', rows: [
    { key: 'size', label: 'Size', min: 0.5, max: 1.7 },
    { key: 'sag', label: 'Perk ↔ Sag', min: 0, max: 1 },
    { key: 'width', label: 'Slender ↔ Wide', min: 0, max: 1 },
    { key: 'sep', label: 'Separation', min: 0, max: 1 },
    { key: 'firm', label: 'Firmness', min: 0, max: 1 },
    { key: 'asym', label: 'Asymmetry', min: 0, max: 1 },
  ]},
  { name: 'Skin', seg: { key: 'race', options: ['Caucasian', 'Tan', 'Black'] }, rows: [
    { key: 'tone', label: 'Tone', min: 0, max: 1 },
  ]},
  { name: 'Areola', rows: [
    { key: 'aSize', label: 'Size', min: 0, max: 1 },
    { key: 'aShade', label: 'Shade', min: 0, max: 1 },
    { key: 'aTex', label: 'Texture', min: 0, max: 1 },
    { key: 'nip', label: 'Nipple', min: 0, max: 1 },
    { key: 'nipX', label: 'Position ↔', min: -1, max: 1 },
    { key: 'nipY', label: 'Position ↕', min: -1, max: 1 },
  ]},
];

const LS_KEY = 'tj1';

const PROBE = typeof location !== 'undefined' && location.search.indexOf('probe') >= 0;

export function buildUI({ onChange, onZen, motion, toast }) {
  const settings = { ...DEFAULTS };
  if (!PROBE) {
    try {
      const saved = JSON.parse(localStorage.getItem(LS_KEY) || '{}');
      for (const k of Object.keys(DEFAULTS)) {
        if (typeof saved[k] === 'number' && isFinite(saved[k])) settings[k] = saved[k];
      }
    } catch (_) {}
  }

  const sheet = document.getElementById('sheet');
  const gear = document.getElementById('gear');
  sheet.innerHTML = '<div class="grab"></div>';
  const inputs = {};

  const segBtns = [];
  for (const g of GROUPS) {
    const h = document.createElement('h3');
    h.textContent = g.name;
    sheet.appendChild(h);
    if (g.seg) {
      const seg = document.createElement('div');
      seg.className = 'seg';
      g.seg.options.forEach((name, i) => {
        const b = document.createElement('button');
        b.textContent = name;
        b.classList.toggle('active', settings[g.seg.key] === i);
        b.addEventListener('click', () => {
          settings[g.seg.key] = i;
          segBtns.forEach((x, j) => x.classList.toggle('active', j === i));
          persist(settings);
          onChange(settings);
        });
        segBtns.push(b);
        seg.appendChild(b);
      });
      sheet.appendChild(seg);
    }
    for (const r of g.rows) {
      const row = document.createElement('div');
      row.className = 'row';
      const lab = document.createElement('label');
      lab.textContent = r.label;
      const inp = document.createElement('input');
      inp.type = 'range';
      inp.min = r.min;
      inp.max = r.max;
      inp.step = (r.max - r.min) / 200;
      inp.value = settings[r.key];
      inp.addEventListener('input', () => {
        settings[r.key] = parseFloat(inp.value);
        persist(settings);
        onChange(settings);
      });
      inputs[r.key] = inp;
      row.appendChild(lab);
      row.appendChild(inp);
      sheet.appendChild(row);
    }
  }

  const btns = document.createElement('div');
  btns.className = 'btns';

  const fs = document.createElement('button');
  fs.className = 'primary';
  fs.textContent = 'Full screen';
  fs.addEventListener('click', () => {
    sheet.classList.remove('open');
    onZen(true);
  });
  btns.appendChild(fs);

  let motionBtn = null;
  if (motion.needsPermission) {
    motionBtn = document.createElement('button');
    motionBtn.textContent = 'Enable motion';
    motionBtn.addEventListener('click', async () => {
      const r = await motion.requestPermission();
      if (r === 'granted') {
        motionBtn.remove();
        toast('motion on — shake it');
      } else {
        toast('motion blocked — check Safari settings');
      }
    });
    btns.appendChild(motionBtn);
  }

  const reset = document.createElement('button');
  reset.textContent = 'Reset';
  reset.addEventListener('click', () => {
    Object.assign(settings, DEFAULTS);
    for (const k of Object.keys(inputs)) inputs[k].value = settings[k];
    segBtns.forEach((x, j) => x.classList.toggle('active', j === settings.race));
    persist(settings);
    onChange(settings);
  });
  btns.appendChild(reset);
  sheet.appendChild(btns);

  gear.addEventListener('click', () => sheet.classList.toggle('open'));
  const fsb = document.getElementById('fsbtn');
  if (fsb) fsb.addEventListener('click', () => { sheet.classList.remove('open'); onZen(true); });
  // click/tap anywhere outside the sheet closes it
  document.addEventListener('pointerdown', (e) => {
    if (!sheet.classList.contains('open')) return;
    if (sheet.contains(e.target) || gear.contains(e.target)) return;
    sheet.classList.remove('open');
  });

  return {
    settings,
    set(k, v) {
      settings[k] = v;
      if (inputs[k]) inputs[k].value = v;
      if (k === 'race') segBtns.forEach((x, j) => x.classList.toggle('active', j === v));
      persist(settings);
      onChange(settings);
    },
    closeSheet() { sheet.classList.remove('open'); },
    removeMotionBtn() { if (motionBtn) motionBtn.remove(); },
  };
}

function persist(s) {
  if (PROBE) return;
  try { localStorage.setItem(LS_KEY, JSON.stringify(s)); } catch (_) {}
}

let toastTimer = null;
export function showToast(msg, ms = 2600) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}
