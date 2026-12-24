# Lossless Waste · 劣化局

> **We never destroy anything. We only waste it.**
> 我们从不破坏任何东西，只负责浪费。

`waste` 是一个「可逆劣化」工具链：把东西搞坏到肉眼可见，但任何一步都能逐字节还原，并且每次操作都留下一张可验证的「浪费收据」。

| 算子 | 做什么 | 浪费的轴 | 还原靠什么 |
| --- | --- | --- | --- |
| `waste rev` | 源码 → 反编译产物的样子：`sub_51fdb`、`arg_1`、`v1`，注释蒸发 | 可读性 | witness 只记被删的字节（重命名映射 + 注释），逐字节还原 |
| `waste rot` | 图片 → 一次确定性压缩劣化（JPEG 默认质量 30） | 画质 / 存储 | witness 保管原件（base64），所以账本比图还大 |

体积膨胀不是这里的卖点——那件事已经有人做了（见[与它们的关系](#与它们的关系)）。我们占的是**可读性、像素，以及可审计的浪费**：产物一定更差，账本一定更大，哈希一定对得上。

想先读一篇完整的项目缘起与设计思路，请看 [INTRODUCTION.md](INTRODUCTION.md)。

## 60 秒演示

```text
$ npm install
$ npm run demo          # 或者手动跑下面的命令

$ waste rev examples/src/login.js
rev  examples/src/login.js
  -> .waste/examples/src/login.js
  legibility 89 -> 11 (heuristic, v0.1)
  renamed 12 bindings (25 edits), removed 4 comments
  witness 4.5 KiB (source 723 B)
  receipt f440d5d602f7

$ waste verify
ok   25da9a0754ce examples/assets/plate.jpg (rot)
ok   f440d5d602f7 examples/src/login.js (rev, legibility 89 -> 11)
2/2 receipts verified

$ waste restore .waste/examples/src/login.js
ok restored examples/src/login.js -> .waste/restored/examples/src/login.js (sha256 97e7949d3b39…)
```

### 源码劣化前后

原始（`examples/src/login.js`，723 B）：

```js
// A small, perfectly ordinary login module.
import { createHash } from "node:crypto";

/**
 * Checks whether the supplied password matches the stored digest.
 * Never store plaintext passwords.
 */
export function verifyPassword(password, salt, digest) {
  // The digest is sha256(salt:password).
  const material = `${salt}:${password}`;
  return createHash("sha256").update(material).digest("hex") === digest;
}

export default function login(user, password, db) {
  // Look up the user first, then verify.
  const { passwordHash, salt } = db.get(user);
  const ok = verifyPassword(password, salt, passwordHash);
  if (!ok) {
    return { user, ok: false, reason: "bad credentials" };
  }
  return { user, ok: true };
}
```

`waste rev` 之后（`examples/src/login.js` → `.waste/examples/src/login.js`，488 B）：

```js
import { createHash as v1 } from "node:crypto";


export function verifyPassword(arg_1, arg_2, arg_3) {
  
  const v2 = `${arg_2}:${arg_1}`;
  return v1("sha256").update(v2).digest("hex") === arg_3;
}

export default function sub_51fdb(arg_4, arg_5, arg_6) {
  
  const { passwordHash: v3, salt: v4 } = arg_6.get(arg_4);
  const v5 = verifyPassword(arg_5, v4, v3);
  if (!v5) {
    return { user: arg_4, ok: false, reason: "bad credentials" };
  }
  return { user: arg_4, ok: true };
}
```

注意命名导出 `verifyPassword` 没有改（对外 API，不能改名）；`export default` 的函数被改名；导入写成 `createHash as v1`；解构简写写成 `passwordHash: v3`。语义不变，`waste restore` 还原出的文件与原件 **sha256 完全一致**（`97e7949d3b39…`）。

### 图片劣化

```text
$ waste rot examples/assets/plate.jpg --quality 30
rot  examples/assets/plate.jpg
  -> .waste/examples/assets/plate.jpg
  20.4 KiB -> 4.1 KiB at quality 30
  witness 27.7 KiB (carries the original)
  receipt 25da9a0754ce
```

省下的 16 KiB 体积，被 27.7 KiB 的账本连本带利收走，还搭上了画质。这就是「净浪费」。还原后哈希与原件一致。

## 安装

```bash
git clone <this-repo> && cd lossless-waste
npm install                  # Node >= 20
node bin/waste.mjs help      # 或 npm link 后直接用 waste
npm test                     # node --test，14 项
npm run demo                 # 跑一遍完整流程
```

包尚未发布到 npm；`package.json` 里 `private: true`，发布前记得改。

## 命令

| 命令 | 说明 |
| --- | --- |
| `waste rev <paths...>` | 劣化源码（文件或目录递归），默认输出到 `.waste/<原相对路径>` |
| `waste rot <images...>` | 单次劣化图片（`.jpg/.jpeg/.png/.webp`），`--quality 1..100`（默认 30） |
| `waste restore <degraded...>` | 从同目录 `.waste.json` 还原；默认写到 `.waste/restored/<source>`；`--out` 可指定文件/目录 |
| `waste verify [--out ROOT]` | 校验所有收据：产物/账本哈希 + 逐字节还原比对 |
| `waste receipts [--json]` | 列出收据 |
| `waste help` / `waste version` | — |

通用选项：`-o, --out <dir>`（输出根，默认 `.waste`）、`--quiet`。同一 `source` 重新劣化时，旧收据会移入 `.waste/receipts/archive/`，避免污染 `verify`。

### 文件布局

```text
.waste/
  <source path>               劣化产物（原件永远不动）
  <source path>.waste.json    witness：还原账本
  receipts/<id>.json          浪费收据
  receipts/archive/           被新收据取代的历史收据
  restored/<source path>      默认还原落点
```

## 四条款契约（摘要）

完整版：[spec/contract.md](spec/contract.md)。

1. **可逆**：`restore(D(x)) == x`，逐字节；工具在写文件之前先自检，失败就不写。
2. **净浪费**：产物 + 账本 + 收据的总占用严格更差，且所声明的轴（可读性/画质）严格下降；不提供隐性“有用”收益。度量确定、可复现，公式写死在 spec 里。
3. **不破坏**：原件不动；产物写到独立目录；`restore` 默认不覆盖任何东西；不执行被处理文件；不做 zip-bomb 式产物。
4. **可组合**（规划中）：witness 自己也能被劣化，形成套娃账本——“藏得越深、账越大”。

收据格式与验证链：[spec/receipt.md](spec/receipt.md)。
算子细节：[rev](spec/operators/rev.md) · [rot](spec/operators/rot.md)。

## 当前实现的边界（v0.1）

- `rev` 支持 `.js/.mjs/.cjs/.jsx/.ts/.tsx`；只做重命名 + 去注释（L1），**不做**控制流平坦化，所以暂时没有 `goto LABEL_12` / 状态机；那是 L2（roadmap）。
- 以下绑定不重命名（witness 的 `notes` 会报数量）：命名导出、非模块脚本的顶层绑定、被 JSX 引用的绑定、TS 类型名/类型参数；出现直接 `eval()` 或 `with` 时整文件跳过重命名。
- 会变化的元信息：`Function.name` 与栈帧里的函数名（值层面的行为不变，见测试里的差分导入断言）。
- Legibility Index 是确定性的**启发式**，不是严肃的代码质量指标；公式见 `src/core/legibility.mjs` 与 `spec/operators/rev.md`。
- `rot` 是单次劣化，不会累计代次；也不会自动 `git checkout` 历史版本。
- 只处理 UTF-8 文本；`rev` 对二进制文件会跳过。所有路径必须位于当前工作目录内。

## 与它们的关系

- **反向压缩（让文件变大）**：这个轴已经有人做了——[Evihcra](https://github.com/Henglie/Evihcra)（不填垃圾字节、靠编码模板低效，默认 300%，7z 可正常解压）以及衍生项目 [AntiZip](https://github.com/azwosile/AntiZip)。我们不复刻，也暂不做体积算子；“体积”只是在路线图里预留的一个可插拔后端位。
- **混淆器**：目标是安全/防逆向，且不可逆；`waste rev` 目标是反编译美学，**必须可逆**、必须出收据、不提供任何保护。
- **格式化器**：让代码更可读；`waste rev` 做反方向，且诚实报告“变丑了多少”。
- **压缩语料库**：[Squishy](https://github.com/JackDanger/squishy-corpus) 是正向 codec 的标准语料；反方向的标准/基准（WasteBench）仍是空位，见 roadmap。
- **无用项目清单**（如 [awesome-useless](https://github.com/RockLeeLegacy/awesome-useless)）：策展；我们交付可运行的工具、契约、测试和收据。
- **愚人节 RFC**：文档玩笑；这里每条规范都配了实现与 `node --test` 校验。

## 路线图

- `rev` **L2**：控制流平坦化（`while (true) switch (state)`，支持 `break/continue/return/try`）、格式化规范化、`--level`。
- `rot` **复利**：`--in-place` + 代次计数 + 以 git 历史作 witness，每次提交退休一点画质；记录 SSIM 曲线。
- **witness 套娃**：`waste rev` 支持 `.json`，把账本本身再劣化一层（C4）。
- **WasteBench**：反向基准——负压缩率、浪费的 CPU 秒、可逆性硬门槛、浪费徽章。
- `waste bloat`：把 Evihcra 之类既有反向压缩器接成插件，验证框架确实能容纳体积轴（注明来源）。
- TypeScript 类型名重命名（需要更完整的 TS scope 处理与编译级校验）。

## 贡献

欢迎提交新的劣化算子，但必须满足四条契约、带规范 + 测试，并保证默认不破坏任何原件。不要提交不可逆的、会把 `verify` 变绿的“优化”。Issue / PR 标题里请带上你的浪费轴。

## License

[MIT](LICENSE)
