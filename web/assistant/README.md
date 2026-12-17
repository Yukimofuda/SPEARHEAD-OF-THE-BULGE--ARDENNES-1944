# 棋盘里的规则助手

打开 [规则助手](https://yukimofuda.github.io/SPEARHEAD-OF-THE-BULGE--ARDENNES-1944/web/?guide=1) 或从桌面左下角进入。网页先做文字匹配，在首次提问时下载约 36 MB 的资源。模型完全在浏览器的 Web Worker 里运行，问句和棋局不上传。开局可以问“还没走棋，美方哪来的 10 分？”。

目前整理了八个主题。每个主题含五种问法和一条简述。检索器比较问题与 48 条索引文本的向量，按最相似的两条加权排序，辅以文字消歧。低置信度时提示核对原文。计分和回合数据来自当前棋盘，助手不能代玩家操作。模型加载失败时仍可使用文字匹配，并有状态提示。

## 依赖和数据

- [BAAI/bge-small-zh-v1.5](https://huggingface.co/BAAI/bge-small-zh-v1.5) 与 [Xenova 量化发布](https://huggingface.co/Xenova/bge-small-zh-v1.5)。模型为 onnx/model_quantized.onnx，分词词表为 tokenizer.json，见 BGE-LICENSE。
- [ONNX Runtime Web 1.22.0](https://github.com/microsoft/onnxruntime/tree/v1.22.0/js/web) 浏览器 WASM 后端，见 ORT-LICENSE。
- topics.js 对应同一版本的网页版规则书，页码将封面计为第 1 页。vectors.f32 是归一化后按行排列的 512 维 CLS 向量，每项为小端 float32。修改问句或条文时，按主题顺序依次编码每组示例及「标题。简述」并重建索引。
- 从仓库根目录运行 `python3 -m http.server 8000`，然后打开 `http://localhost:8000/web/?guide=1`。Worker 和模块需要同源 HTTP 服务。
