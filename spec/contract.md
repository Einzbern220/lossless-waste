# The Waste Contract v0.1

> 目标不是把东西弄坏，而是**在随时能完好无损地还原的前提下，把“浪费”这件事做得可验证**。

## 术语

- **劣化算子（operator）**：一个函数 `D(x, params) -> x'`，把一个产物变得更差。
- **witness**：与 `x'` 一起产出的账本，足以把 `x'` 还原为 `x`。写在 `<degraded>.waste.json` 旁边。
- **receipt（浪费收据）**：一次操作的不可抵赖记录：输入/产物/witness 的 sha256、大小、度量、契约验证结果。写在 `.waste/receipts/<id>.json`。
- **净浪费（net waste）**：产物的有用性下降，且没有任何隐性补偿收益；连账本一起算，总占用（字节/算力/可读性）严格变差。

## 四条硬契约

### C1 · 可逆（Reversible）

对任意输入 `x`（字节串）：

```
R(D(x)) == x        // 逐字节相等，不是“看起来一样”
```

- witness 必须携带还原所需的信息：被删/被替换掉的字节；对不可逆的变换（如 `rot`），携带原始字节。
- 工具在写出任何产物之前先做一次自检；自检失败则不写、不生成收据。
- `waste verify` 必须能在只有磁盘产物（degraded + witness + receipt）的情况下重放还原并比对哈希。

### C2 · 净浪费（Net waste）

- 每个算子必须声明自己浪费的是哪条轴：可读性（rev）、保真度/存储（rot）、算力（未来算子）。
- 必须报告度量差值；不许暗中提供“有用的”替代收益。
- 账本本身计入总账：`degraded + witness + receipt` 的总占用应高于原始输入，或至少在所声明的轴上有严格损失。信息不会消失，只会变成账本。
- 度量必须是确定的、可复现的、在 spec 里写死公式的。**不科学的度量要明说自己不科学**（见 rev 的 Legibility Index）。

### C3 · 不破坏（Non-destructive）

- 原始输入永远不被修改；产物写到独立的 `--out` 根目录（默认 `.waste/`）。
- `restore` 默认写到 `.waste/restored/`，绝不覆盖原文件；需要显式 `--out` 才写到别处。
- 默认无体积/时间炸弹：不生成 zip-bomb 式产物，不执行被处理文件里的代码。
- 产物在磁盘上可被就地丢弃；损失的只是这一次劣化，原件仍在。

### C4 · 可组合（Composable）— 规划中

- witness 本身也是一份产物，可以被再次劣化；这会形成“套娃”的账本塔。
- 协议已为 `waste rev .waste/x.waste.json --out .waste2` 留位（当前版本未实现 witness 的 rev 劣化，因为 witness 是 JSON，`.json` 尚不在 rev 扩展名内）。“藏得越深、账越大”。

## 验证链

```
receipt.result.sha256   == sha256(degraded file)
receipt.witness.sha256  == sha256(witness file)
receipt.source.sha256   == sha256(restore(degraded, witness))
```

任何一环对不上，`waste verify` 报 FAIL 并以非零退出。重跑算子时，同一 `source` 的旧收据会移入 `receipts/archive/`，不参与校验。

## 非目标

- 不做防篡改存储系统，也不做区块链。收据就是几个 JSON 文件 + 哈希。
- 不保证“有用性”在语义上可定义；只保证所声明的轴可度量、可复现。
- 不做安全防护：`waste` 不是混淆器，不是 DRM，也不是压缩器。
