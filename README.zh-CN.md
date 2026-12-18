# CodePort —— 从 Markdown 直达源码

**简体中文** · [English](README.md)

<img src="media/codeport_logo.png" alt="CodePort" width="96" />

![VS Code](https://img.shields.io/badge/VS%20Code-1.90%2B-blue) ![License](https://img.shields.io/badge/license-MIT-blue) ![Engine](https://img.shields.io/badge/engine-CodeGraph-orange)

把光标放在 Markdown 里写下的名字上，直接跳到它的源码。CodePort 把跳转定义、Peek、查找所有引用、Hover
带进笔记的围栏代码块与行内代码，外加可点击的 `path/file.c:42` 链接 —— 底层读
[CodeGraph](https://github.com/colbymchenry/codegraph) 索引。打开 `codeport.source.enabled` 后，同一套
跳转也作用于源码文件本身。

## 快速上手

**1. 安装扩展。** 先打包一次，再安装打出来的文件（也可以在 VS Code 里走扩展视图 → `…` →
*Install from VSIX…* 选同一个文件）：

```sh
npm install && npm run package
code --install-extension codeport-*.vsix
```

**2. 给项目建一次索引。** CodePort 只读 CodeGraph 索引，不负责建。

```sh
npm i -g @colbymchenry/codegraph --registry=https://registry.npmjs.org
cd <你的项目> && codegraph index
```

> 必须用官方 npm 源。npmmirror 这类镜像没有 CodeGraph 的平台包，而 npm 会把「取不到的可选依赖」当成功 ——
> 装的时候一切正常，第一次用就崩。

**3. 跳转。** 在那个项目里打开笔记，把光标放在代码块或行内代码中的名字上，按 **F12**（或
**Ctrl+Click**）。

## 能做什么

| 我想…… | 操作 |
| --- | --- |
| 跳到定义 | 光标放在代码或行内代码里的 `nx_start()` 上，**F12** / **Ctrl+Click** |
| 在源码文件里跳转 | 打开 `codeport.source.enabled`，然后在 C、C++、Rust、Go、TypeScript 等文件里对任意名字按 **F12** |
| 不离开笔记看定义 | **Alt+F12** |
| 知道为什么是这个定义 | 悬停：签名、`file:line`，以及这次判断依据的证据 |
| 找出所有使用 | **Shift+F12** |
| 打开被提到的文件 | **Ctrl+Click** `src/main.c:42` 或 `docs/diagram.svg` |
| 把提及变成指向定义的链接 | 右键行内代码 → **CodePort: Insert Source Link** |

最后一项会把 `` `nx_start()` `` 改写成 `[nx_start()](../sched/init/nx_start.c#L123)`。

### 一份笔记，和它的跳转

````markdown
# Scheduler

Call `nx_start()` to initialise the scheduler; it is declared in `include/nx/sched.h:42`.

```c
nxsched_add_readytorun(tcb);
```
````

- `nx_start`、`nxsched_add_readytorun` 跳到各自定义。
- `include/nx/sched.h:42` 打开该文件第 42 行。
- 悬停其中任何一个都会说明为什么选中这个定义。

同名多定义会给出通常的 Peek 列表。C/C++ 项目若有 `compile_commands.json`，列表收窄成这次构建真正使用的那个
定义——它编译的翻译单元，或 `-march`/`-mcpu` 指定的架构目录，所以架构相关头文件也能精准跳转。

## 源码文件（可选）

`codeport.source.enabled` 把同一套导航扩展到源码文件。打开后，**F12**、**Alt+F12**、**Shift+F12**
作用于光标下的标识符，覆盖 C、C++、Rust、Go、Python、TypeScript、Java 等 CodeGraph 建了索引的语言。
本地不做解析，标识符直接查图谱 —— 所以它给的是没有语言服务器的代码树（内核、裸构建）里的导航，
而不是 clangd 的替代品。

默认关闭，定位是兜底：在没有任何其他跳转能力的地方才开，比如没有 `compile_commands.json` 的内核树。
语言服务器已经认得这个文件时，CodePort 的候选会和它的结果并排出现在同一个 Peek 列表里，等于两个引擎
回答同一个请求。Hover 仍然只作用于 Markdown —— 每个标识符弹两个 Hover 是噪声。

## 路径链接

任意文件类型都行，而且只有目标真实存在时才生成链接。

```
`/home/me/proj/src/main.c:42`   绝对路径 —— 打开第 42 行
`src/main.c:42`                 相对路径 —— 依次试 searchPaths、工作区根、笔记所在目录
`docs/diagram.svg`              图片、JSON、Markdown —— 什么都行
`src/Makefile`                  没有扩展名，写成路径就算
```

笔记不在代码树里时，用 `codeport.codeLink.searchPaths` 给它加起始目录。路径链接完全不经过图谱，没装
CodeGraph 也能用。

## 设置

| 设置 | 默认 | 作用 |
| --- | --- | --- |
| `codeport.enabled` | `true` | 总开关 |
| `codeport.definition.enabled` | `true` | Markdown 里的跳转定义 |
| `codeport.references.enabled` | `true` | 查找所有引用 |
| `codeport.hover.enabled` | `true` | Hover |
| `codeport.source.enabled` | `false` | 源码文件里的跳转定义与查找所有引用；建议在没有其他跳转能力时再开 |
| `codeport.codeLink.searchPaths` | `[]` | 相对路径链接的额外起始目录 |
| `codeport.trace` | `messages` | `CodePort: Show Log` 的日志级别（`off` 仍报告警告与错误） |

「CodeGraph 装在哪」刻意不做成设置项：装上就在 `PATH` 上，CodePort 从那里加载。索引里放什么 —— 哪些文件、
哪些语言、忽略什么 —— 是 CodeGraph 自己的 `codegraph.json`。

## 环境要求

- VS Code 1.90 或更新。
- 安装了 CodeGraph 且项目已建索引（`codegraph index`）。没有它，路径链接照常可用，但符号导航会报
  「no definition found」。
- 窗口能触达的某个项目已建 CodeGraph 索引：工作区文件夹，或文件自身路径上的某个上级目录。笔记本身可以在
  别处 —— 放在自己没建索引的工作区文件夹里，或以工作区外的路径打开（比如经符号链接）—— 都照样能通过窗口里
  任意带索引的文件夹解析。

## 命令

`CodePort: Go to Definition` · `CodePort: Peek Definition` · `CodePort: Find All References` ·
`CodePort: Insert Source Link` · `CodePort: Show Log` · `CodePort: Show Index Statistics` ·
`CodePort: Show Index Rebuild Command`

## 做不到什么

- **宏。** `#define` 的名字不在图里，`SOME_MACRO` 形式的提及跳不了。
- **正文。** 只扫描围栏代码块与行内代码，句子里的名字不当作符号。
- **编译器级语义。** 重载、模板、`#ifdef` 分支都按名字与 import 匹配，歧义名字可能选中错的那个 ——
  悬停会写出用了哪些证据。
- **围栏代码块里的链接。** Markdown 不在那里渲染链接，所以插入源码链接只改行内代码。
- **带类型语义的源码导航。** 源码文件里的「提及」就是光标下的标识符，所以成员访问按成员名去查，
  同一个名字在两份代码树下都有定义时给出 Peek 列表，而不是猜你指的是哪一份。

## 排错

| 现象 | 处理 |
| --- | --- |
| 「no definition found」 | 打开 `CodePort: Show Log`。通常是项目没建索引（`codegraph index`），或者这个名字是宏 |
| 「CodeGraph was not found」 | `npm i -g @colbymchenry/codegraph` —— CodePort 从 `PATH` 加载它 |
| 歧义名字跳错了 | 悬停看证据；在笔记里写限定形式（`` `nx::start()` ``） |
| 在 `.c` 文件里按 F12 没反应 | 打开 `codeport.source.enabled`；装了语言服务器时，默认拿到的是它的结果 |
| 大改之后结果过期 | 在项目里跑 `codegraph sync` |

## 更多

- [CodeGraph](https://github.com/colbymchenry/codegraph) —— CodePort 读取的图谱引擎
- [架构](docs/ARCHITECTURE.zh-CN.md) —— 一次提及如何变成一次跳转，以及能力边界
- [更新日志](CHANGELOG.md) · [Issues](https://github.com/rongbc/codeport/issues)

## 开发

`npm install` → `npm run check`（typecheck、build、测试）· `npm run package` 产出 `codeport-*.vsix` ·
F5 启动 Extension Development Host。设计说明见 [docs/ARCHITECTURE.zh-CN.md](docs/ARCHITECTURE.zh-CN.md)。

MIT —— 见 [LICENSE](LICENSE)。
