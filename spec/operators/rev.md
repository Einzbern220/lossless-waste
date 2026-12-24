# Operator: `rev` — Reverse-Engineering Aesthetics

**轴：可读性。** 让源码看起来像被反编译器吐出来的：名字是 `sub_51fdb` / `arg_1` / `v1`，注释蒸发，但格式化、字符串、运算符保持原样，语义不变。

## 变换（当前 L1）

用 `@babel/parser` 解析（`.js/.mjs/.cjs/.jsx/.ts/.tsx`，`sourceType: unambiguous`，JSX 开启；TS 文件加 `typescript` 插件），然后**只做文本区间替换**，不重新打印 AST：

1. **注释**
   - 行注释：整段删除（保留换行）。
   - 块注释：单行块注释替换为一个空格（避免 `a/*x*/b` 粘连成 `ab`）；包含换行的多行块注释替换为换行符 `\n`（遵循 JS ASI 语义，避免 `return /*\n*/ 42` 语义改变）。
2. **标识符重命名**（scope-aware，只改真正绑定到同一 binding 的出现位置；自由变量、属性名、标签、保留字不动）
   - 函数声明/函数表达式名 → `sub_<hex5>`（`sha256(filename:name:start)` 前 5 位）
   - 类声明/类表达式名 → `cls_<hex5>`
   - 参数 → `arg_1`, `arg_2`, …
   - 其余绑定（变量、导入、catch 参数…）→ `v1`, `v2`, …
   - 名字分配避开文件中出现的任何标识符，避免与全局名/自由变量冲突。
3. **保持 API 的形状**
   - 命名导出（`export function foo`、`export const foo`、`export { foo }`）的绑定**跳过重命名**，导出名不变。
   - `export default function foo()` 可以重命名（默认导出对外不暴露名字）。
   - 导入绑定重命名会写成 `import { orig as v1 }`；对象/解构简写写成 `{ key: v1 }`。
   - 非 module 的脚本里，Program 级绑定视为全局导出，跳过重命名（模块文件不受影响）。
4. **保守跳过**
   - 出现直接 `eval()` 或 `with` 的文件：跳过所有重命名（仍去注释，witness 里记 note）。
   - 被 JSX 引用的绑定：跳过（JSX 名不是普通 Identifier，避免改坏）。
   - TS 的类型名（`type`/`interface`/类型参数）暂不改名；同时作为 TS 类型引用（`TSTypeReference`，如 `class User` 用于 `u: User`）或 `TSTypeQuery`（`typeof config`）的值绑定也保守跳过并在 `notes` 记录，避免破坏 TS 类型检查。

## 可逆性

witness 只保存**被替换掉的原文**与产物中的输出区间（并附带 `kind`/`original`/`mangled` 元信息用于局部揭晓与教学检查）：

```json
{
  "operator": "rev",
  "bom": false,
  "edits": [
    { "outStart": 0, "outEnd": 0, "inText": "// top comment\n", "outText": "", "why": "comment", "kind": "comment" },
    { "outStart": 14, "outEnd": 16, "inText": "createHash", "outText": "v1", "why": "rename", "kind": "import", "original": "createHash", "mangled": "v1" }
  ],
  "stats": { "renamedBindings": 12, "renameOps": 25, "commentsRemoved": 4 },
  "notes": ["renames skipped (1): named export (API preserved)"]
}
```

还原：按 `outStart` 扫描产物，未触碰的字节原样拷贝，遇到区间就写回 `inText`。因为除了被替换的字节以外，源码一个字符都没动，所以可以做到 **逐字节** 还原（包括原始空白、缩进、CRLF、BOM）。还原前不需要重新解析 JS。

（早期方案是把原件整个塞进 witness 来“还原”；现在不这么干了——账本只记被删的东西，更接近“浪费收据”的本意。）

## 语义边界

- 值层面的行为保持不变（测试见 `test/rev.test.mjs` 的差分导入测试）。
- 会变的元信息：`Function.name`（函数被改名后 `.name` 变 `sub_…`）、栈帧里的函数名。匿名函数表达式被变量重命名后 `.name` 的推断值也会变。
- 不做控制流改写（不会生成 `goto` / 状态机）、不重排格式。那属于 L2，见下。

## Legibility Index v0.1（启发式）

```
score = round(100 * (0.65 * readableNames/identifiers
                   + 0.25 * min(1, commentDensity/0.03)
                   + 0.10 * min(1, meanIdentifierLength/8)))
readableName := len >= 4 且不匹配 /^(v|arg|cls|sub)_?[0-9a-f]+$/i
commentDensity := commentChars / 非空白代码字符数
```

这不是严肃的代码质量指标；它只是把“变丑了”变成可复现的确定性数字。公式写在 `src/core/legibility.mjs` 顶部，改动公式要升 `v0.2` 并更新本段。

## 确定性

同一文件同一版本 ⇒ 结果逐字节一致：`sub_` 地址由 `filename:name:start` 哈希得到；`vN/arg_N` 按遍历顺序分配；遍历顺序由 Babel 给定。

## 限制 / 已知问题

- 只做词法 + 绑定级劣化，**看起来还不够像 IDA**：没有 `goto LABEL_12`、没有状态机、没有类型强转。
- TypeScript 的 `type`/`interface` 名与类型参数不改。
- 命名导出、脚本全局、JSX 相关绑定不重命名（witness 的 `notes` 会给出数量）。
- JSX/Flow/decorator 等实验语法未全面测试。

## L2 计划（未实现）

- 控制流平坦化：将函数体编译为 `while (true) { switch (state) { … } }` 风格的状态机（需要正确处理 `break/continue/return/try`，并配差分执行测试）。
- 可选格式化规范化（长行、Unicode 转义等）。
- 命令行 `--level 2`，L2 产物必须同样通过逐字节还原 + 语义差分测试。
