// Tokenization for the bundled, case-sensitive BERT Chinese vocabulary only.
// CJK text and punctuation are separate tokens. Latin words and numbers use
// the vocabulary's greedy longest-prefix WordPiece algorithm.
const boundary = /[\p{P}\u0021-\u002F\u003A-\u0040\u005B-\u0060\u007B-\u007E\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u{20000}-\u{2a6df}\u{2a700}-\u{2b73f}\u{2b740}-\u{2b81f}\u{2b820}-\u{2ceaf}\u{2f800}-\u{2fa1f}]/u;
const controls = /[\p{C}\uFFFD]/u;

export function tokenize(question, {model}) {
  const {vocab, continuing_subword_prefix: prefix, max_input_chars_per_word: max} = model;
  const unknown = vocab[model.unk_token];
  const ids = [vocab['[CLS]']];
  let word = [];
  function flush() {
    if (!word.length) return;
    const start = ids.length;
    for (let i = 0; i < word.length;) {
      let j = word.length > max ? i : word.length;
      for (; j > i; --j) {
        const piece = (i ? prefix : '') + word.slice(i, j).join('');
        if (Object.hasOwn(vocab, piece)) {
          ids.push(vocab[piece]);
          break;
        }
      }
      if (j === i) {
        ids.length = start;
        ids.push(unknown);
        break;
      }
      i = j;
    }
    word = [];
  }
  for (const char of question) {
    if (/\s/u.test(char)) flush();
    else if (controls.test(char)) continue;
    else if (boundary.test(char)) {
      flush();
      ids.push(vocab[char] ?? unknown);
    } else word.push(char);
  }
  flush();
  return [...ids.slice(0, 127), vocab['[SEP]']];
}
