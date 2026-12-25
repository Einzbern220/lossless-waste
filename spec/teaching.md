# Teaching Toolkit (`reveal` & `teach`)

基于 `rev` 算子的逐字节可逆编辑表（`.waste.json`），`waste` 提供了一套面向代码阅读、重构训练、编译原理与作用域教学的配套工具。所有工具均严格遵守 [contract.md](contract.md)（尤其是 C3：不修改原件、不执行学生提交代码）。

## 1. 渐进式揭晓：`waste reveal`

`waste restore` 负责完整逐字节还原；`waste reveal` 允许按维度或按步局部揭晓，适合课堂逐步给提示：

```bash
# 查看可揭晓的分组顺序（默认不剧透原名；加 --show-answers 显示原名）
waste reveal .waste/examples/src/login.js --list

# 只恢复注释，保留所有反编译风格变量名
waste reveal .waste/examples/src/login.js --only comments

# 按教学顺序揭晓前 3 个分组（顺序：function -> class -> import -> param -> var -> comment）
waste reveal .waste/examples/src/login.js --step 3

# 只揭晓指定符号在整个作用域中的所有引用
waste reveal .waste/examples/src/login.js --symbols sub_51fdb,arg_1

# 不加任何过滤条件 = 全部揭晓（等同于把原件输出到 stdout）
waste reveal .waste/examples/src/login.js
```

可用分类（`--only`）：`comments`、`functions`、`classes`、`imports`、`params`、`vars`、`all`。
还原前会同样核验劣化文件的 `resultSha256` 与每个替换区间的 `outText`，防止在被篡改的文件上做局部拼接。

## 2. 课堂作业打包：`waste teach pack`

```bash
waste teach pack examples/src/login.js -o .waste-teach
```

生成两个互相隔离的目录：

```text
.waste-teach/
  student/                    直接发给学生（不含 .waste.json 或任何剧透）
    README.md                 练习说明
    <source path>             劣化后的可运行代码
  teacher/                    教师端留存
    originals/<source path>   原始源码副本
    waste/                    完整可校验的 waste 目录（可用 waste verify --out <dir>/teacher/waste 校验）
    manifest.json             机器可读的题目清单与符号映射
    ANSWER_KEY.md             Markdown 格式参考答案表
    classroom.html            零依赖离线交互式课堂演示页
```

整个 bundle 目录可以整体移动或改名：`verify` / `restore` / `teach page` 会从当前文件位置推断输出根目录，重新定位收据与 witness 里记录的文件，不依赖打包时的 cwd。重复执行 `teach pack` 会重建 `teacher/waste/receipts/`，不会留下上一次的旧收据。

## 3. 静态作业检查：`waste teach check`

```bash
waste teach check submission/login.js --bundle .waste-teach
waste teach check submission/login.js --bundle .waste-teach --json
```

出于安全与契约 C3，检查器**只做静态 AST 分析，绝不执行学生代码**：
- 语法合法性检查（`@babel/parser`）
- 对外导出 API 完整性检查（named exports 与 default export 是否与原模块一致）
- Legibility Index 对比（劣化基线 → 学生重构版 → 教师原版）
- 剩余反编译风格标识符统计（`sub_*`、`cls_*`、`arg_*`、`v*`）与注释补充情况

已知限制：`export * from` 这种转发导出只比较数量（原文件与学生版本是否都保留了同样数量的 star re-export），不解析目标模块里具体导出了哪些名字；需要精确检查时请改用显式命名导出。

语法错误或破坏对外导出 API 时以非零退出码返回，便于接入课程 CI / 自动评分脚本。

## 4. 离线交互式课堂演示页：`waste teach page`

```bash
waste teach page examples/src/login.js -o classroom.html
# 或直接传入已劣化的文件：
waste teach page .waste/examples/src/login.js -o classroom.html
```

生成单个自包含 HTML 文件（无外部 CDN、离线可用，支持中英文切换），包含三个模式：
1. **代码刮刮卡（Scratch-Card Reveal）**：点击任意彩色 token 按词法作用域同步揭晓/隐藏全部引用；悬停高亮同一 binding 并查看 witness 偏移记录；实时显示 Legibility 分数与 C2 字节账本对比。
2. **学生重构练习（Student Refactoring）**：在线为每个劣化标识符输入推断名称，左侧代码按作用域实时更新，并可一键切换对比参考原名。
3. **账本与契约校验（Witness & Contract）**：展示 SHA-256 验证链、保守跳过说明（`witness.notes`）以及完整的区间替换表。
