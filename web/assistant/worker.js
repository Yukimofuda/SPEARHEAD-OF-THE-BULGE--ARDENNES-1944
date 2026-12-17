// Keep ONNX initialization and inference off the WebGL render thread.
import * as ort from './ort/ort.wasm.min.mjs';
import topics from './topics.js';
import {tokenize} from './wordpiece.js';

ort.env.wasm.numThreads = 1; // No cross-origin isolation required on GitHub Pages.
ort.env.wasm.proxy = false;
ort.env.wasm.wasmPaths = new URL('./ort/', import.meta.url).href;
ort.env.logLevel = 'error';

const dim = 512;
let tokenizer, session, vectors;

async function load(name) {
  const response = await fetch(new URL(name, import.meta.url));
  if (!response.ok) throw new Error(name + ' HTTP ' + response.status);
  return name.endsWith('.json') ? response.json() : response.arrayBuffer();
}

async function init() {
  // Load both large files on the first question. Otherwise the runtime only
  // starts its download once the entire ONNX graph has arrived.
  const [spec, index, model, wasm] = await Promise.all([
    load('tokenizer.json'), load('vectors.f32'), load('bge.onnx'),
    load('ort/ort-wasm-simd-threaded.wasm'),
  ]);
  tokenizer = spec;
  vectors = new Float32Array(index);
  const rows = topics.reduce((sum, topic) => sum + topic.examples.length + 1, 0);
  if (vectors.length !== rows * dim) throw new Error('规则索引长度不符');
  ort.env.wasm.wasmBinary = new Uint8Array(wasm);
  try {
    session = await ort.InferenceSession.create(new Uint8Array(model), {
      executionProviders: ['wasm'], graphOptimizationLevel: 'all',
    });
  } finally {
    delete ort.env.wasm.wasmBinary;
  }
}

// Same normalized CLS embeddings and 75:25 top-two aggregation as the Python demo.
async function rank(question) {
  const ids = tokenize(question, tokenizer);
  const tensor = data => new ort.Tensor('int64', data, [1, ids.length]);
  const feeds = {
    input_ids: tensor(BigInt64Array.from(ids, BigInt)),
    attention_mask: tensor(new BigInt64Array(ids.length).fill(1n)),
    token_type_ids: tensor(new BigInt64Array(ids.length)),
  };
  const {last_hidden_state: hidden} = await session.run(feeds);
  const query = hidden.data.slice(0, dim);
  hidden.dispose();
  const norm = Math.hypot(...query);
  if (!(norm > 0)) throw new Error('无效的查询向量');
  let offset = 0;
  return topics.map(({examples}) => {
    let first = -Infinity, second = -Infinity;
    for (let row = 0; row <= examples.length; row++) {
      let dot = 0;
      for (let i = 0; i < dim; i++) dot += query[i] * vectors[offset++];
      const cosine = dot / norm;
      if (cosine > first) [first, second] = [cosine, first];
      else if (cosine > second) second = cosine;
    }
    return .75 * first + .25 * second;
  });
}

const fatal = error => self.postMessage({error: String(error)});
let last = Promise.resolve();
self.onmessage = ({data: {id, question}}) => {
  // A session is reused across questions. Run one query at a time.
  last = last.then(async () => self.postMessage({id, scores: await rank(question)})).catch(fatal);
};
init().then(() => self.postMessage({ready: true}), fatal);
