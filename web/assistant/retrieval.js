import topics from './topics.js';

const unknown = {
  id: 'unknown', title: '还没找到可靠的条文', page: 0,
  text: '可以换个问法，或打开规则书核对。当前支持计分、胜负、移动、回合、天气、增援、堆叠和地形。',
};
function result({id, title, page, text}, method, confidence = 0) {
  return {id, title, page, text, method, confidence};
}
const clean = q => typeof q === 'string' ? Array.from(q.trim()).slice(0, 128).join('') : '';

// Lightweight, synchronous phrase retrieval before or without the 36 MB model
// download. These cues never supply a score or change the state of the game.
const hints = {
  score: [/胜利点|分数|得分|计分|积分|几比几|比分|记分|加分|减分|扣分|天气优势|分值|分哪去|城镇分|分从哪|\b[ag]vp\b/iu,
          /(?:\d+|十|几|多少)(?:个)?分|少了?.{0,2}分|(?:美方|美军|开局).{0,9}(?:10|十|领先)/u],
  move: [/不能动|不能走|不能移动|怎么动|不让动|走不|拖不|动不|走不了|动不了|移不动|没法走|弹回|跳回|回到原|下不了|不让走|拖回|一动不动|可以动|能动|能走|不动了/u,
         /移动|拖动|拖拽|拖了|松手|退回|轮到|首回合|第一回合|第1回合/u],
  tie: [/半分|0[.．]5|平局|和棋|平手|大胜|小胜|算赢|算输|判平|输赢|胜负|谁赢|谁胜|分差|和局|平分|差一分/u,
        /(?:差|领先).{0,4}分|赢了|算胜|获胜|赢吗/u],
  turn: [/一共几|多少轮|几轮|几回合|多少回合|总回合|多少个回合|第八回合|第8回合|最后一轮|总共|什么时候结束|结局/u,
         /结束|多久|打完|玩完|下完|几轮|一局|一盘/u],
  weather: [/晴天|天晴|晴朗|暴雪|下雪|浓雾|起雾|雾天|什么时候放晴|转晴|下雨/u, /天气|风雪|大雾|变晴|放晴/u],
  reserve: [/增援|援军|后备|进场|入场|预备队/u, /上场|援兵|新棋子|被占/u],
  stack: [/堆叠|重叠|叠放|叠在|能叠|同一格|同格|放一起|放在一起|叠一起|一格几|几枚|踩着|跨过|穿过/u,
          /两枚|两个棋子|一格.{0,5}(?:多少|上限)|格子.{0,4}(?:堆|放)|友军|叠/u],
  terrain: [/地图|图案|地形|海拔|深浅|图例|底色|村庄|河流|六角格/u, /颜色|格子边|地貌|高低/u],
};

function lexical(question) {
  const q = question.normalize('NFKC').replace(/\s/g, '');
  return topics.map(({id}) => {
    const [strong, weak] = hints[id];
    const high = strong.test(q), low = weak.test(q);
    return high && low ? 1 : high ? .9 : low ? .65 : 0;
  });
}

function best(scores) {
  return scores.map((score, i) => ({score, i})).sort((a, b) => b.score - a.score);
}

export function quickSearch(question) {
  const q = clean(question);
  const [first, next] = best(lexical(q));
  return result(first.score > next.score ? topics[first.i] : unknown, 'local', first.score);
}

let engine = null;
let nextId = 0;

// Importing this module or calling quickSearch does not start a worker or
// download the tokenizer, ONNX graph, vectors, or the Wasm runtime.
function connect() {
  if (engine) return engine;
  const worker = new Worker(new URL('./worker.js', import.meta.url), {type: 'module'});
  const pending = new Map();
  let resolveReady, rejectReady;
  const ready = new Promise((ok, fail) => { resolveReady = ok; rejectReady = fail; });
  // A local result is already on screen. Allow slow mobile connections to
  // finish a first download without discarding it at the three minute mark.
  const timeout = setTimeout(() => close('模型加载超时'), 360000);
  function close(reason) {
    clearTimeout(timeout);
    const error = new Error(reason || '模型加载失败');
    worker.terminate();
    if (engine?.worker === worker) engine = null;
    rejectReady(error);
    for (const task of pending.values()) task.reject(error);
    pending.clear();
  }
  worker.onerror = event => close(event.message);
  worker.onmessageerror = () => close('无法读取模型结果');
  worker.onmessage = ({data}) => {
    if (data.error) return close(data.error);
    if (data.ready) {
      clearTimeout(timeout);
      resolveReady();
    } else {
      pending.get(data.id)?.resolve(data.scores);
      pending.delete(data.id);
    }
  };
  engine = {worker, pending, ready};
  return engine;
}

export async function warmup() {
  await connect().ready;
}

export async function search(question) {
  const q = clean(question);
  if (!q) return result(unknown, 'local');
  try {
    const {worker, pending, ready} = connect();
    await ready;
    const scores = await new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, {resolve, reject});
      worker.postMessage({id, question: q});
    });
    const [first, second] = best(scores);
    const [hint, other] = best(lexical(q));
    // Only use a clear phrase match to disambiguate nearby semantic matches.
    // The returned BGE confidence is the cosine-based score, not a probability.
    if (hint.score > other.score && scores[hint.i] >= .46 && first.score - scores[hint.i] <= .15) {
      return result(topics[hint.i], 'bge', scores[hint.i]);
    }
    if (first.score < .56 || (first.score < .64 && first.score - second.score < .035)) {
      return result(unknown, 'bge', first.score);
    }
    return result(topics[first.i], 'bge', first.score);
  } catch {
    return quickSearch(q);
  }
}
