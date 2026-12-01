# ttml-processor

面向 Apple Music 与 AMLL（Apple Music-like Lyrics）的逐字同步歌词（TTML）全流程工程化处理工具。

支持歌词工作区提取与回写、歌曲元数据抓取、Option C 音译、音节切分与卡拉OK高亮、辅助轨单播、AMLL TTML DB 投稿门禁与格式规范校验。

## 安装与快速上手

### 作为 Agent Skill 安装

```bash
bunx skills add ChouChiu/ttml-processor -y -g
# 或
npx skills add ChouChiu/ttml-processor -y -g
```

未安装 `skills` CLI 时，可直接将 [`skills/ttml-processor/SKILL.md`](skills/ttml-processor/SKILL.md) 载入 AI 编程助手中使用。

### 作为独立仓库使用

```bash
git clone https://github.com/ChouChiu/ttml-lyrics-processor.git
cd ttml-lyrics-processor
bun install
```

## 核心特性

| 领域 | 功能特性 | 说明 |
| :--- | :--- | :--- |
| **工作区架构** | **轻量 JSON 提取与安全回写** | 提取为纯文本 JSON（体积缩减 70%~95%），避免 LLM 上下文超长；回写时 100% 保护毫秒级时间戳 |
| **投稿合规** | **AMLL DB 门禁（DB01–DB26）** | 复刻 amll-ttml-db `lyric_checker_bot` 硬性检查，并叠加公开审核细则；`--db` 一键给出规则编号与出处 |
| **音译引擎** | **Option C 规范与音节切分** | 支持韩语（`koroman`）、日语（`kuroshiro`）、中文拼音；`--segment` 支持非拉丁语按比例细切与高亮同步 |
| **辅助轨** | **翻译/音译单播，杜绝双重翻译** | 默认 `--aux split`：翻译行内 `x-translation`、音译集中 `<transliterations>`；`--aux both` 保留旧版双轨 |
| **元数据系统** | **平台聚合抓取与投稿字段校验** | 整合 QQ 音乐与网易云元数据及平台 ID；校验 `album`、平台 ID、纯数字 `ttmlAuthorGithub` 与 `ttmlAuthorGithubLogin` 配对 |
| **演唱者模型** | **DB 标准 agent 类型** | 独唱 `person`（v1…）、合唱 `group`（v1000）、其他 `other`（v2000）；`--single-column` 才强制全局 `group` 以防分屏 |
| **结构组织** | **Genius 曲式与和声隔离** | 自动生成 `itunes:songPart` 容器与时间对齐；背景和声（`x-bg`）翻译与音译完全隔离封装 |
| **高保真排版** | **空格独立成音节与实体安全** | 词间空格默认写成 span 之间的纯文本（AMLL DB 规范），`--space trailing` 兼容 Apple 风格；XML 实体安全转义 |


## 5 步标准工作流程

```bash
# 1. 结构与歌手发现（可选）
bun run genius "歌手名 歌名" --ttml

# 2. 导出轻量工作区
bun run pipeline export song.ttml -o workspace.json

# 3. 补全歌曲元数据
bun run meta "歌手名 歌名" --apply workspace.json

# 4. 回写并构建最终 TTML（默认已符合 AMLL DB 排版）
bun run pipeline build song.ttml workspace.json -o completed.ttml [--segment] [--space trailing] [--aux both] [--single-column]

# 5. AMLL TTML DB 投稿门禁 + 仓库检查
bun run validate completed.ttml --db
bun test
bun run check
```

> 投稿前先到 <https://amlldb.bikonoo.com/search.html> 检索是否已有该曲目：已有则为「歌词补正」，需注明原 PR 编号并保留原作者信息。

## 命令行工具速查

### 1. 流水线工具 (`pipeline`)

```bash
# 导出轻量 JSON（缺省 -o 时输出至 stdout）
bun run pipeline export <input.ttml> [-o <workspace.json>]

# 从工作区回写生成符合规范的 TTML
bun run pipeline build <input.ttml> <workspace.json> -o <output.ttml> \
  [--no-roman] [--segment] [--space separate|trailing] [--aux split|both|head] \
  [--single-column] [--ttm-title]

# 校验 TTML 文件规范性（--db 启用 AMLL DB 投稿门禁）
bun run pipeline validate <file.ttml> [--db]
```

### 2. 歌曲元数据抓取 (`meta`)

```bash
bun run meta "<歌手 歌名 或 歌曲链接>" [选项]

# 核心选项：
#   --source <qq|netease|all>   查询平台（默认: all，QQ 音乐优先，网易云补缺）
#   --select <n>                选用候选序号（默认: 1）
#   --apply <workspace.json>    写入工作区（仅填补空缺字段，平台 ID 始终保留）
#   --force                     强制覆盖已有字段
#   --json                      以 JSON 格式输出结果
```

### 3. 曲式结构与演唱者抓取 (`genius`)

```bash
bun run genius "<歌手 歌名 或 Genius URL>" [选项]

# 核心选项：
#   --ttml         输出可直接复用的 <ttm:agent> 与 <div> 骨架
#   --lyrics, -l   打印带演唱者归属的逐行歌词
#   --select <n>   选用搜索候选序号（默认: 1）
#   --json         输出原始 JSON 结构
```

### 4. 独立规范校验器 (`validate`)

```bash
bun run validate <file.ttml> [--db] [--json] [--rules]
```

- 规范档（默认）：AMLL 引擎解析与布局状态、命名空间、元数据与 `<songwriters>`、键名唯一性、时间戳单调性、Track A 覆盖、Option C 音译合规性、`x-bg` 隔离。
- `--db`：叠加 AMLL TTML DB 投稿门禁（`DB01`–`DB26`）：歌曲/艺人/专辑/平台 ID/纯数字作者 ID/时间戳倒流为**硬性错误**，键序、双轨重复、空格、括号、行尾标点、songPart、BCP-47 等为**审核提示**。
- `--rules`：打印全部规则、级别与上游条款出处。


## 项目结构

```text
.
├── package.json                 # 根工作区配置与便利命令入口
├── README.md                    # 项目说明文档
├── LICENSE                      # MIT 授权协议
└── skills/
    └── ttml-processor/          # Agent Skill 核心包
        ├── SKILL.md             # AI 助手系统工作流定义
        ├── index.ts             # 模块统一导出入口
        ├── package.json         # 依赖与脚本定义
        ├── examples/            # 黄金参考样例（raw / workspace / completed）
        ├── references/          # 权威规范文档（DB 合规、TTML 规范、演唱者模型、翻译准则）
        ├── scripts/             # 命令行入口（shared / pipeline / meta / genius / validate）
        ├── src/                 # 核心逻辑实现
        │   ├── lang.ts          # 语系检测与 BCP 47 语言标签映射
        │   ├── romanizer.ts     # Option C 罗马音转译引擎
        │   ├── types.ts         # 数据结构定义
        │   ├── ttml/            # TTML 文档处理体系
        │   │   ├── build.ts     # TTML 文档构建与组装编排
        │   │   ├── document.ts  # DOM 查询与常量定义
        │   │   ├── export.ts    # 工作区轻量提取
        │   │   ├── segment.ts   # 音节切分、时间戳细分与段落重构
        │   │   ├── time.ts      # 时间戳解析、格式化与倒流检测
        │   │   ├── validate.ts  # 双引擎规范校验（spec / amll-db 双档）
        │   │   ├── amll-db.ts   # AMLL TTML DB 投稿规则引擎（DB01–DB26）
        │   │   └── xml.ts       # XML 转义与排版美化
        │   ├── genius/          # Genius 结构与歌词抓取
        │   └── metadata/        # QQ 音乐与网易云元数据抓取及解析
        └── tests/               # 单元测试与端到端回归测试套件
```


## 参考链接

- [AMLL (Apple Music-like Lyrics)](https://github.com/Steve-xmh/applemusic-like-lyrics)
- [AMLL TTML DB Wiki（投稿规范）](https://github.com/amll-dev/amll-ttml-db/wiki)
- [W3C TTML 规范](https://www.w3.org/TR/ttml1/)
- [Agent Skills 规范](https://skills.sh)


## 许可证

[MIT](LICENSE)
