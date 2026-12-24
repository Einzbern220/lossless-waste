# 介绍：Lossless Waste（劣化局）

> **We never destroy anything. We only waste it.**
> 我们从不破坏任何东西，只负责浪费。

`waste` 是一个把「无用」做成可验证工程的小工具链：用可逆的方式把东西变差，并且每次劣化都留下可校验的收据。它不压缩文件、不保护代码、也不删除任何东西——它只负责把浪费做得很认真。

## 为什么做这个

「吃屎科技」的经典例子是**反向压缩**：让压缩包比原文件还大，却还能正常解压。这个点子很好，但到 2026 年 11 月已经被 [Evihcra](https://github.com/Henglie/Evihcra) 做掉，而且出现了衍生项目 [AntiZip](https://github.com/azwosile/AntiZip) 继续在体积轴上内卷。再做一个“增肥率 500%”的压缩器，只会被叫作复刻。

我们想换个方向：**不卷体积，卷契约。**

绝大多数“无用科技”是一次性的玩笑：看一眼，笑一下，然后没有然后。缺失的东西是一种可以被检验的无用性——它是否真的可逆？是否真的没有暗中帮忙？浪费了多少，谁来证明？如果把这些问题答清楚，无聊的玩笑就变成了一件小而完整的东西。

于是有了 Lossless Waste：

- **可逆劣化**：把结果搞坏，但保证能逐字节还原；
- **净浪费**：产物、账本、收据加起来，总账严格为正（更差）；
- **浪费收据**：每次操作都有哈希、度量与契约自检结果，可以重放验证。

信息守恒是这个项目里最黑色幽默的部分：你丢掉的可读性、画质，都得在账本里记回来。账本不会让东西变好，它只是让“浪费”这件事变得无可抵赖。

## 它是什么

目前有两个算子：

### 1. `waste rev`：把源码变成反编译产物

重命名所有能重命名的绑定（`v1`、`arg_1`、`sub_51fdb`），注释蒸发，格式与语义不动。命名导出、脚本全局等我行我素地保留，witness 会把跳过原因记在 `notes` 里。witness 只保存被替换掉的原文，所以还原不需要重新解析——直接按编辑表拼回去，逐字节一致。

```js
// 之前
export default function login(user, password, db) {
  const { passwordHash, salt } = db.get(user);   // Look up the user first, then verify.
  ...
}

// 之后
export default function sub_51fdb(arg_4, arg_5, arg_6) {
  const { passwordHash: v3, salt: v4 } = arg_6.get(arg_4);
  ...
}
```

### 2. `waste rot`：让图片烂一次

按给定 quality 重新编码（默认 30），画质下降、体积变小。witness 保管原件（base64），因此账本比图片还大——省下的字节被账本连本带利收走。这是对 C2「净浪费」最直白的演示。

### 收据与验证

每次操作输出一张 `.waste/receipts/<id>.json`：输入、产物、witness 的 sha256、大小、度量（如可读性指数 89 → 11）、契约自检结果。`waste verify` 会重算所有哈希，并把产物按 witness 还原后与原件哈希比对。任何一方被改过都会 FAIL。

验证链：

```
receipt.result.sha256  == sha256(degraded)
receipt.witness.sha256 == sha256(witness)
receipt.source.sha256  == sha256(restore(degraded, witness))
```

## 为什么不是别的东西

- **不是压缩器**：体积轴已经有人做了，我们不重造。体积只作为路线图里的一个可插拔后端位。
- **不是混淆器**：混淆器为目标服务（防逆向），不可逆且不提供证明；`rev` 是为了美学，必须可逆、必须出收据，不提供任何安全价值。
- **不是破坏性恶作剧**：原件永不被修改；`restore` 默认写到 `.waste/restored/`，不覆盖任何文件；不做 zip-bomb 式产物。
- **不是基准（目前）**：反向基准 WasteBench 在路线图里，等有了更多算子再办。
- **不是愚人节 RFC**：每条规范都配了实现和 `node --test` 用例（当前 14 项全过）。

## 怎么玩

```bash
git clone https://github.com/Einzbern220/lossless-waste
cd lossless-waste
npm install                 # Node >= 20
npm test                    # 14 项：可逆性、语义等价、CLI、篡改检测
npm run demo                # rev → rot → verify → restore 全流程

node bin/waste.mjs rev examples/src/login.js
node bin/waste.mjs rot examples/assets/plate.jpg --quality 30
node bin/waste.mjs verify
node bin/waste.mjs restore .waste/examples/src/login.js
```

详细命令、文件布局与当前边界见 [README.md](README.md)；契约见 [spec/contract.md](spec/contract.md)；算子细节见 [spec/operators/rev.md](spec/operators/rev.md) 与 [spec/operators/rot.md](spec/operators/rot.md)。

## 现在到哪一步

v0.1，可运行、可验证，但远没有“像 IDA”：

- `rev` 还是 L1（重命名 + 去注释），没有 `goto LABEL_12`、没有状态机；
- TypeScript 类型名暂不改名；命名导出、JSX 绑定等保守跳过；
- `rot` 只做单次劣化，不会累计代次，也不从 git 历史取 witness。

接下来想做的（roughly in order）：

1. `rev` L2：控制流平坦化（`while (true) switch (state)`）与格式化规范化；
2. `rot` 复利劣化：`--in-place` + 代次计数 + 以 git 历史为 witness，每次提交退休一点画质；
3. witness 套娃：把账本本身再劣化一层（C4）；
4. WasteBench：给故意变坏的算法办反向基准与排行榜；
5. `waste bloat`：接入 Evihcra 等既有反向压缩器作为可插拔后端。

## 最后

无用科技通常被当作玩笑；这个项目想把它当工程来做：定义契约、写测试、留收据、承认边界。它没有解决任何真实问题，但每一个“没有解决”都留了证据。

如果你也有一个想把东西变差的想法——欢迎带着你的浪费轴来提 issue。但先说好：**必须可逆。**

---

### Abstract (EN)

**Lossless Waste** is a reversible-degradation toolkit. Every operator makes an artifact measurably worse while guaranteeing byte-exact restoration; every run leaves a hash-pinned receipt so the waste can be audited. It is not compression, not obfuscation, and not a destructive prank. Two operators ship today: `waste rev` turns source code into decompiler-flavoured output (comments gone, bindings renamed to `v1` / `arg_1` / `sub_51fdb`, formatting preserved) with a witness containing only the replaced bytes; `waste rot` degrades images in one deterministic pass while keeping the forensic original in the witness. `waste verify` replays the restore and checks every hash. Node ≥ 20, MIT.
