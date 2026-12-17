// The guide never submits game actions. All score rows come from the live victory panel.
import { quickSearch, search } from './assistant/retrieval.js';
import { readPage, initBook } from './rulebook.js?v=20261217';

const $ = s => document.querySelector(s);
const text = s => $(s)?.textContent.trim() || '';
const panel = $('#askBody'), answer = $('#answer'), sources = $('#sources'), input = $('#question');
const mode = $('#guideMode'), mobile = matchMedia('(max-width: 820px)');
let rule, baseline, version = 0;
const intro = '8 个主题 · 问句留在本机，首次提问会下载约 36 MB 模型资源。';
mode.textContent = intro;
initBook(); // The WebGL board may still be loading when someone scans the QR code.

function add(parent, tag, content, className = '') {
  const el = document.createElement(tag);
  el.textContent = content;
  el.className = className;
  parent.append(el);
  return el;
}

function toggle(show, focus = false) {
  panel.hidden = !show;
  $('#askOpen').hidden = show;
  $('#askOpen').setAttribute('aria-expanded', String(show));
  if (show) {
    if (mobile.matches) $('#right').classList.add('mclosed');
    const pop = $('.rail [data-pop][aria-expanded="true"]');
    if (pop) pop.click();
    paint();
    if (focus && !mobile.matches) input.focus();
  } else input.blur();
}

$('#askOpen').onclick = () => toggle(true, true);
$('#askClose').onclick = () => toggle(false);
$('.rail').addEventListener('click', () => toggle(false));
$('#stage').addEventListener('pointerdown', () => {
  if (mobile.matches && !panel.hidden) toggle(false);
});
addEventListener('keydown', e => {
  if (e.key === 'Escape' && $('#book').hidden && !panel.hidden) toggle(false);
}, true);

function readScore() {
  const rows = Array.from(document.querySelectorAll('#vpTable tr')).slice(1)
    .map(row => Array.from(row.cells, c => c.textContent));
  if (!rows.length) return null;
  const towns = rows.filter(r => /（[123]）/.test(r[0]) && +r[2] > 0);
  const totals = [towns.reduce((sum, town) => sum + Number(town[2]), 0),
    ...['无单位脱离','天气优势','德军损失'].map(k => Number(rows.find(r => r[0].includes(k))?.[2] || 0))];
  return {towns: towns.map(r => r[0].split('（')[0]), totals, a: text('#hudA'), g: text('#hudG')};
}

function showScore(s) {
  if (!baseline) baseline = s;
  add(answer, 'h3', '美方 '+s.a+' 分，德方 '+s.g+' 分');
  const names = ['美方控制的城镇', '德方无单位脱离', '天气优势', '德方损失'];
  s.totals.forEach((value, i) => {
    const row = add(answer, 'div', names[i], 'split');
    add(row, 'b', value+' 分');
  });
  const gone = baseline.towns.filter(x => !s.towns.includes(x));
  const got = s.towns.filter(x => !baseline.towns.includes(x));
  const changes = [];
  if (gone.length) changes.push('美方失去'+gone.join('、'));
  if (got.length) changes.push('美方取得'+got.join('、'));
  if (baseline.totals[0] !== s.totals[0]) changes.push('城镇分从 '+baseline.totals[0]+' 变为 '+s.totals[0]);
  if (baseline.totals[2] !== s.totals[2]) changes.push(s.totals[2] ? '天气优势加回 1 分' : '天气优势也少了 1 分');
  const note = changes.length ? changes.join('，')+'。' : '按当前局面预估，第 8 回合结束时才判胜负。';
  add(answer, 'p', note, 'note');
}

function paint() {
  const turn = text('#turnTrack .now'), phase = text('#phaseRail .now');
  $('#guideState').textContent = turn ? '第 '+turn+' 回合 · '+phase : '棋盘载入中';
  if (!rule) return;
  answer.replaceChildren();
  sources.replaceChildren();
  add(answer, 'h4', rule.id === 'unknown' ? '未找到对应条文' : '相关规则　'+(rule.id === 'score' ? '胜利点的计算' : rule.title));
  const score = rule.id === 'score' && readScore();
  if (score) showScore(score);
  else {
    if (rule.id === 'move' && turn) add(answer, 'h3', turn === '1' ? '当前仍在首回合' : '已过首回合，请看行动方与可走范围。');
    add(answer, 'p', rule.text);
    if (rule.id === 'move' && turn) add(answer, 'p', '棋盘提示　'+text('#orderText'), 'note');
  }
  for (const n of rule.id === 'score' ? [24,25] : [rule.page]) {
    if (n) add(sources, 'button', '翻到规则书第 '+n+' 页 ↗').onclick = () => readPage(n);
  }
  if (!rule.page) add(sources, 'button', '浏览整本规则书 ↗').onclick = () => readPage(1);
}

const watch = new MutationObserver(() => { if (!panel.hidden) paint(); });
for (const selector of ['#vpTable','#turnTrack','#phaseRail','#orderText']) {
  watch.observe($(selector), {childList:true, subtree:true, characterData:true});
}

$('#askForm').onsubmit = async e => {
  e.preventDefault();
  const q = input.value.trim();
  if (!q) return;
  const id = ++version;
  baseline = null;
  input.blur();
  $('#guideIntro').hidden = true;
  $('#guideAgain').hidden = answer.hidden = false;
  panel.scrollTop = 0;
  // Let slow connections use a local literal match before the model is ready.
  rule = quickSearch(q);
  mode.textContent = '文字匹配 · 正在加载语义模型…';
  paint();
  try {
    const result = await search(q);
    if (version !== id) return;
    rule = result;
    mode.textContent = rule.method === 'bge' ? 'BGE 语义检索 · 8 个主题' : '文字匹配 · 语义模型暂不可用';
    paint();
  } catch {
    if (version === id) mode.textContent = '文字匹配 · 语义模型暂不可用';
  }
};
$('#guideAgain').onclick = () => {
  version++;
  input.value = '';
  rule = baseline = null;
  sources.replaceChildren();
  $('#guideAgain').hidden = answer.hidden = true;
  $('#guideIntro').hidden = false;
  mode.textContent = '8 个主题 · 请按页码核对原文';
};
for (const b of document.querySelectorAll('#guideIntro button')) {
  b.onclick = () => { input.value = b.textContent; $('#askForm').requestSubmit(); };
}
if (new URLSearchParams(location.search).get('guide') === '1') toggle(true);
