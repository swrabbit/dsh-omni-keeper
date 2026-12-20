<p align="center">
  <img src="https://raw.githubusercontent.com/swrabbit/dsh-omni-keeper/main/icon.svg" width="72" height="72" alt="DSH Omni Keeper icon">
</p>

<h1 align="center">DSH 管家 · DSH Omni Keeper</h1>

<p align="center">
  统一管理 DeepSeek Harness 的工作区会话、插件、侧栏入口与任务通知。
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-omni-keeper"><img alt="npm" src="https://img.shields.io/npm/v/dsh-omni-keeper.svg"></a>
  <a href="https://www.npmjs.com/package/dsh-omni-keeper"><img alt="npm downloads" src="https://img.shields.io/npm/dt/dsh-omni-keeper.svg"></a>
  <a href="https://github.com/swrabbit/dsh-omni-keeper/blob/main/LICENSE"><img alt="license" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
  <img alt="DSH" src="https://img.shields.io/badge/DSH-%3E%3D0.2.2--rc.1-6f5cff.svg">
</p>

DSH 管家是一个带左侧栏入口的 DSH 插件。它把散落在 DSH 各处的事情收进一个管理页：
按工作区查看和清理会话（含跨会话正文搜索、用量统计、批量合并导出）、查看和更新已装插件与侧栏入口、
管理删除后的回收站、备份与恢复插件设置，以及设置任务完成、失败或等待操作时的提醒。通知中心会保留
本机提醒历史，静音规则可以按时段、提醒类型或工作区只留记录、不打扰。

> 插件不主动上报数据，也不含遥测；所有数据都留在本机，联网只发生在你主动触发的操作里，具体见「数据与权限」。

## 界面预览

| 会话管理 | 通知中心 |
| --- | --- |
| ![会话管理](https://raw.githubusercontent.com/swrabbit/dsh-omni-keeper/main/docs/screenshots/01-sessions.png?v=0.6.4) | ![通知中心](https://raw.githubusercontent.com/swrabbit/dsh-omni-keeper/main/docs/screenshots/02-notifications.png?v=0.6.4) |

| 插件管理 | 回收站 |
| --- | --- |
| ![插件管理](https://raw.githubusercontent.com/swrabbit/dsh-omni-keeper/main/docs/screenshots/03-plugins.png?v=0.6.4) | ![回收站](https://raw.githubusercontent.com/swrabbit/dsh-omni-keeper/main/docs/screenshots/04-trash.png?v=0.6.4) |

<details>
<summary>更多界面截图</summary>

| 任务状态通知 | 静音规则 |
| --- | --- |
| ![任务状态通知](https://raw.githubusercontent.com/swrabbit/dsh-omni-keeper/main/docs/screenshots/05-notify-tasks.png?v=0.6.4) | ![静音规则](https://raw.githubusercontent.com/swrabbit/dsh-omni-keeper/main/docs/screenshots/06-notify-quiet.png?v=0.6.4) |

| 其他已加载插件 | 插件详情 |
| --- | --- |
| ![其他已加载插件](https://raw.githubusercontent.com/swrabbit/dsh-omni-keeper/main/docs/screenshots/07-plugins-other.png?v=0.6.4) | ![插件详情](https://raw.githubusercontent.com/swrabbit/dsh-omni-keeper/main/docs/screenshots/08-plugin-detail.png?v=0.6.4) |

</details>

## 功能

### 会话管理

- 按工作区分组展示会话：标题、最后活动时间、消息数、日志占用，以及运行中、已归档、
  空会话等状态徽标。
- 搜索、按活动时间 / 大小 / 标题排序；当前工作区高亮；列表自动刷新，会话变化及时同步。
- 悬停会话行可查看摘要卡片：标题、工作区与路径、消息数 / 大小 / 最后更新时间、运行中 / 已归档 / 空会话徽标，以及右侧按钮可执行的操作；卡片跟随光标、不会遮住右侧按钮，窗口较窄时自动落到行下方。默认 400ms 触发，可在设置中关闭，或改为 300 / 400 / 600 / 800 毫秒。
- 列表「删除会话」的行为可在设置中二选一，默认移入回收站：
  - **归档**：只从侧栏隐藏，随时可以取消归档，不移动磁盘文件。
  - **移入回收站**（默认）：先把运行中的会话解绑，再把日志目录移入插件回收站；可以恢复，
    删除后还有撤销提示。
  - **永久删除**：直接删除会话日志目录，并同步清理投影缓存、溢出缓存、工作区挂载、
    归档/置顶状态与会话索引；运行中的会话禁止删除。
  - 删除前是否弹确认框由设置「删除前二次确认」统一控制，覆盖列表删除、彻底删除、清空回收站与清理空会话。
- 批量选择、批量归档、批量删除。
- 批量选择后可「合并导出」：按所选顺序合并为一个 Markdown / 纯文本 / JSONL 文件。
- 清理空会话（仍先移入回收站）、「空间占用排行」Top 5、删除前导出会话日志。
- 会话自动整理：会话管理工具栏入口；弹窗内设置闲置天数、大小阈值、是否包含空会话、排除工作区与执行动作（归档 / 移入回收站），规则摘要与候选列表实时预演；启用后可勾选并执行，默认关闭。
- 侧栏显示预设：精简 / 全部显示。

### 统计

- 会话管理工具栏的统计入口（柱状图图标）会从右侧打开统计抽屉，抽屉只覆盖当前面板；可拖动左缘调整（与内容搜索共用并记忆；双击左缘或点头部「恢复默认宽度」重置）。
- 时间范围：全部 / 近 7 天 / 近 30 天（按最近活动），可按工作区筛选。
- 汇总卡片：会话总数、运行中、空会话、已归档、总占用、总消息数。
- Top 10 排行：按大小或消息数排序，带占用条；按工作区表格展示会话数、运行中、占用、消息数与最近活动。
- 抽屉右上角可导出当前筛选结果的 CSV（UTF-8 BOM，字段：会话、工作区、状态、大小、消息数、最近活动、创建时间）。

### 内容搜索

- 会话管理工具栏的放大镜入口会从右侧打开搜索抽屉，只覆盖当前面板；宽度与统计抽屉共用（可拖动左缘调整，双击左缘或点头部「恢复默认宽度」重置）。支持全部工作区、「仅用户消息」与时间范围（全部 / 近 7 天 / 近 30 天）。
- 按需扫描会话标题与正文，不建索引、不搜索思考过程；输入至少 2 个字符后自动搜索（防抖），按 Enter 可立即搜索；扫描过程显示进度并可取消，结果上限 100 条。标题命中不占每会话的正文配额，「仅用户消息」时不返回标题。
- 结果按会话分组，命中片段高亮并标注「标题 / 用户 / 助手」，标题命中排在正文结果之前；点击结果打开对应会话。默认每会话最多显示 3 条正文命中。

### 通知管理

- 任务完成、任务失败、等待操作/审批时提醒；已处理 DSH 审批请求的 waterfall 短路问题，
  等待审批也能收到提醒。
- 提醒方式：
  - **横幅**：仅当 DSH 在后台或窗口失焦时出现；窗口在前台时不弹横幅。
  - **声音**：前台、后台都会播放，可单独关闭。
- **桌面通知权限**：横幅需要先授权系统通知；「桌面通知」卡片顶部显示授权状态（已授权 / 尚未授权 / 已被拒绝 / 不支持），可随时「重新检测」；被拒绝时「如何开启」会弹出分平台步骤（Windows / macOS / Web），Windows 桌面端还可复制设置路径。
- 音量滑杆与数字输入；内置提示音试听；支持自定义 mp3 / wav / ogg。
- **通知中心**：提醒历史保存在本机，区分未读 / 已读；支持整体收起 / 展开、「全部标为已读」「清空记录」（清空前会二次确认），
  点击条目直接打开对应会话；未读数显示在「通知管理」标签与通知中心标题上，侧栏入口在有未读时也会显示一个状态圆点（完成绿🟢、等待输入琥珀🟡、失败或中断红🔴）。
  默认渲染最近 30 条，滚动到底自动加载更多，并在列表底部提示已加载条数。
  可切换是否记录历史，并设置保留时长（7 / 30 / 90 天或永久，默认 30 天、最多 500 条）。
- **未读判定**：窗口在后台、失焦、不在当前会话，或插件面板挡住会话时，通知记为未读；
  回到前台且当前会话可见时自动标为已读；重连后会话状态未知时先按未读处理；空会话不记录。
- **静音规则**（只抑制提醒；开启记录时，通知中心仍会记录）：
  - **免打扰时段**：每天在设定时间段内不弹横幅、不响提示音；开始时间晚于结束时间表示跨天，
    例如 22:00–08:00。
  - **静音「任务完成」提醒**：只静音「任务完成」这一类；失败、异常打断、等待操作不受影响，
    照常提醒。
  - **按工作区静音**：勾选的工作区只写入通知中心，不弹横幅、不响提示音；未勾选的工作区不受影响。
- **快速跳转**：按 `Ctrl+Alt+K`（macOS `⌘+Option+K`，可在「设置 → DSH 管家 → 快捷键」修改）打开面板；支持跨工作区搜索会话、工作区、设置分页、插件入口与操作，输入 ≥2 个字符后还会在后台搜索会话正文，命中以「对话内容」组显示并可回车打开；可用 chips 在全部 / 管家 / 设置 / 插件 / 工作区 / 会话之间过滤，按最近使用排序，列表滚动到底自动加载。会话管理页工具栏也有入口。
  可直接打开各管理标签、宿主设置分页、对应插件面板（失败时回退到插件管理并带过滤）、恢复回收站会话、复制 Session ID，以及全部标为已读 / 清空通知历史 / 打开数据目录 / 刷新数据。
- 点击通知直接切换到对应会话；可一键恢复默认设置。
- **防休眠**（Beta）：在生成回复时或应用运行期间阻止系统进入睡眠，避免长任务因休眠断网中断；
  「对话时」与「始终」是两个独立开关，默认都开。
- 桌面通知不可用时，自动回落到应用内角标提示。

### 插件管理

- 查看当前 profile 的插件清单、版本、来源、bundle 信息和注册的侧栏入口；行内徽标区分
  内置 / 官方 / 第三方 / 本地插件 / 预设，并显示自身兼容性（兼容 / 未声明 / 未知）。
- 按状态（全部 / 已启用 / 已禁用）与来源（全部来源 / 内置 / 官方 / 第三方 / 本地插件 / 预设）筛选，
  支持「全部展开」；搜索可按插件名称、包名或入口 id 过滤。
- 展开插件行查看详情：完整包名、入口 id、版本、来源、安装方式、作用域、所属预设、加载状态、
  只读原因、是否可卸载，以及兼容范围（`engines.dsh`）与兼容性原因。
- 逐项开关侧栏入口，即时生效并持久化；可禁用 / 启用插件，或卸载插件（带图标与二次确认）。
- 「检查更新」会向 npm registry 查询第三方插件的最新版本（只发包名），有新版时在行内显示版本号；每个插件可在自己那一行直接更新。
- 更新时弹窗显示当前阶段与已用时间，可关掉弹窗在后台继续；失败项会给出具体原因与不兼容版本提示。
- 只隐藏入口，不会停用插件本体；内置插件入口始终保留，内置插件与官方插件的可操作性会区分提示。

### 回收站

- 列出已删除会话的原工作区、原路径、大小和删除时间。
- 恢复到原路径并重新挂回工作区；也可以单项或批量彻底删除、清空回收站。
- 回收站元数据保存在每个条目的 `~/.dsh/storages/dsh-omni-keeper/trash/<trashId>/.dsh-omni-keeper-trash.json`，不碰 DSH 自己的会话存储格式。

### 备份与恢复

- 在设置页「DSH 管家」把插件设置、回收站、通知历史和第三方插件清单导出为 `.tar.gz`，默认保存到插件数据目录的 `backups/`。
- 支持从备份目录或任意位置选择 `.tar.gz`，预览后恢复；恢复列表里也可删除单个备份；导出路径可改，并显示本次备份文件名。
- 从备份恢复前先校验并预览内容；回收站冲突可选跳过 / 覆盖 / 重命名；恢复会覆盖当前设置，建议先导出一份。
- 恢复时只安装备份中「未安装」的第三方插件，已安装版本保持现状；失败继续下一个并显示原因，可取消剩余安装。备份不包含会话日志和插件安装包。

### 界面与本地化

- 中 / 英双语，跟随 DSH 语言自动切换。
- 使用 DSH 主题 token，自动适配 light / dark；设置页与通知页的关键行使用统一的线性图标。
- 设置页位于「设置 → DSH 管家」，与侧栏入口使用同一枚管家图标。

## 安装

DSH 自带【插件】页（侧边栏【插件】），下面几种方式任选一种；装完都要完全退出并重启 DSH（用 `dsh web` 起的 Web UI 刷新页面即可）。

### 方式一：【插件】页 → 从 npm 安装（推荐）

1. 侧边栏打开【插件】→ 已安装。
2. 点右上「添加插件」，选择「从 npm 安装」，输入：

```text
dsh-omni-keeper
```

3. 安装完成后完全退出并重启 DSH。插件会以 bundle 形式并入当前 profile。

### 方式二：【插件】页 → 发现（需开启实验特性并添加索引源）

【发现】标签默认不出现，并且 DSH 自带的默认索引里搜不到本插件，要先自己添加索引源。

1. 【插件】→ 已安装 → 实验性插件，打开「自定义插件索引」。
2. 切到【发现】，点搜索框左侧的索引名下拉 →「管理索引源…」。
3. 在「源地址」里填下面任一地址，点「添加」：

   - `https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json`
   - `https://awesome-dsh-plugin.com/index.json`（备用）

4. 回到【发现】，搜索 **DSH 管家** 或 `dsh-omni-keeper`，点击安装。
5. 装好后在【插件】→ 已安装里点一次「检查更新」，确认是最新版本；这个索引的更新节奏不稳定，偶尔会给出旧版本。
6. 安装完成后完全退出并重启 DSH。

### 方式三：【插件市场】（第三方插件，需先安装）

【插件市场】不是 DSH 自带的，是第三方插件 dsh-market（[github.com/dsh-market/dsh-market](https://github.com/dsh-market/dsh-market)），数据来自 awesome-dsh-plugin 索引——本插件已收录在其中，所以在里面能直接搜到。装上它之后，侧边栏会多一个【插件市场】入口，【插件】页里也会多一个「插件市场」标签；没装就没有这两个入口。

```sh
dsh plugin --profile desktop add dshmarket
```

也可以在【插件】页「添加插件 → 从 npm 安装」里输入 `dshmarket`。安装后重启 DSH，打开【插件市场】，搜索 **DSH 管家** 或 `dsh-omni-keeper`，点击安装，再完全退出并重启 DSH。

### 使用 dsh CLI 安装（备选）

```sh
# 安装
dsh plugin --profile desktop add dsh-omni-keeper

# 或更新到最新版
dsh plugin --profile desktop update dsh-omni-keeper@latest
```

`--profile` 后填你在用的 profile 名（DSH Desktop 默认是 `desktop`）。安装完成后重启 DSH Desktop；
如果用的是 `dsh web` 启动的 Web UI，刷新页面即可，无需构建。

### 从源码运行（本地开发）

源码在 `src/`，构建产物在 `dist/`（不入库）。clone 仓库后先构建一次，再 `npm link`
或把本目录加到 profile 的 `node_modules`，否则插件加载不到 `dist/index.js`：

```sh
npm install
npm run build     # 生成 dist/index.js（宿主）与 dist/client.js（客户端单文件）
```

改完源码重新 `npm run build` 并重启 DSH 生效。目录结构与各命令说明见
[`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md)。

## 使用指南

安装后重启 DSH（Web UI 刷新页面即可），左侧栏底部会出现「DSH 管家」入口；点击后在主工作区打开管理页。顶部标签依次为：

- **会话管理**：按工作区查看和清理会话，支持删除（移入回收站 / 永久删除）、批量归档、清理空会话；工具栏也提供快速跳转入口。
- **通知管理**：提醒历史与未读状态、记录开关与保留时长、「桌面通知」权限状态与提醒方式（横幅 / 声音）、静音规则和自定义提示音。
- **插件管理**：查看已安装插件与侧栏入口，按状态 / 来源筛选，展开详情查看版本、来源与兼容性，逐项开关入口、禁用 / 启用或卸载插件；插件描述可「译成中文」；检查更新后可在行内直接更新第三方插件。
- **回收站**：恢复已删除的会话，或彻底删除 / 清空。

标签上会显示会话数与回收站条数，通知有未读时显示未读数；侧栏入口也会出现状态圆点（颜色随未读类型变化）。任意页面按 `Ctrl+Alt+K`（macOS `⌘+Option+K`）打开快速跳转面板，键位可在「设置 → DSH 管家 → 快捷键」重新录制；入口被隐藏后，可从「设置 → DSH 管家 → 显示侧栏入口」恢复。

设置页在「设置 → DSH 管家」，包含删除会话行为、删除前二次确认、会话行悬停预览与预览延迟、快捷键、显示侧栏入口、默认导出格式、清除翻译缓存、打开数据目录、备份与恢复、清空回收站，以及「恢复默认设置」/「恢复侧栏入口显示」与「关于」（仅版本号）。提醒方式、声音和静音规则在「通知管理」标签内。

## 数据与权限

插件的数据都保存在本机；下表是默认位置（`~` 为用户主目录，设置了 `DSH_HOME` 时以它为准）。

| 内容 | 位置 |
| --- | --- |
| 插件设置、侧栏隐藏项、通知设置 | `~/.dsh/storages/dsh-omni-keeper/state.json` |
| 回收站 | `~/.dsh/storages/dsh-omni-keeper/trash/<trashId>/` |
| 回收站条目元数据 | `~/.dsh/storages/dsh-omni-keeper/trash/<trashId>/.dsh-omni-keeper-trash.json` |
| 自定义提示音 | `~/.dsh/storages/dsh-omni-keeper/sounds/<normal 或 interrupt>.<mp3 / wav / ogg>`（单个文件最大 2 MB） |
| 插件描述翻译缓存 | `~/.dsh/storages/dsh-omni-keeper/translations.json`（最多 400 条，保留 90 天） |
| 运行诊断日志 | `~/.dsh/storages/dsh-omni-keeper/diagnostics.log`（最大 512 KB，超限只留末尾 128 KB） |
| 备份文件 | `~/.dsh/storages/dsh-omni-keeper/backups/*.tar.gz`（含插件设置、回收站、通知历史与第三方插件清单；不含会话日志和插件安装包） |
| 通知历史与已读状态 | 本机 `localStorage`（键 `dsh-omni-keeper:notify-log`，默认保留 30 天、最多 500 条，可在通知管理页调整或关闭），以及同前缀的界面偏好、最近使用等记录 |
| 会话日志 | `~/.dsh/sessions/<workspace>/session-<uuid>/session.v4.jsonl.zstd`（由 DSH 管理；插件只读取内容，删除或恢复时移动 / 删除目录） |

读写都通过 DSH 的 Host 服务完成，本机接口只接受同源 POST 并做连接信任校验。点击插件详情里的「译成中文」时，待翻译的插件描述会经 DSH 的模型服务发送一次，译文缓存在本机。检查插件更新，或从备份恢复时安装缺失的第三方插件，会向 npm registry 查询包的最新版本（只发送包名与版本，不上传本地数据）；下载失败不影响已恢复的设置、回收站和通知历史。

插件**不会**：

- 上传会话内容、日志或工作区路径；
- 读取与插件功能无关的文件；
- 修改 DSH 安装目录或全局 npm 包；
- 在后台自动删除任何会话。

需要彻底清理插件数据时，删除 `~/.dsh/storages/dsh-omni-keeper/` 目录，并清除本机 `dsh-omni-keeper:` 开头的 `localStorage`；回收站里的会话会一并丢失。

## 兼容性

- 开发和主要验证环境：**DSH Desktop 0.3.0-rc.3（Windows）**；上一个主要验证版本是 0.2.2-rc 系列。
- DSH Desktop 目前提供 **Windows 与 macOS** 安装包；Linux 没有桌面端，请使用 `dsh web` 启动的 Web UI，本插件在 Web UI 中同样可用。
- `package.json` 声明 `engines.dsh: ">=0.2.2-rc.1"`，下限保持不变；**0.3.0-rc.3 已实测正常**（会话读取、内容搜索、快速跳转、统计、通知管理、回收站、导出与插件更新均通过回归）。macOS 桌面端与 Web 端尚未做完整回归，0.2.3 及 0.3.x 的中间版本也未逐版验证；遇到平台差异或兼容问题，欢迎提 issue。
- 插件页会显示自身的兼容状态（兼容 / 不兼容 / 未声明 / 未知）；判定基于 `engines.dsh` 与 semver 范围。

### 注意事项

- **侧栏入口依赖宿主界面**：入口的显示/隐藏基于 DSH 客户端样式实现；宿主更新导致类名变化时，入口可能重新出现，但不会报错，也不影响插件本体。
- **永久删除不可撤销**：会直接删除会话日志目录，无法撤销；需要保留恢复余地时请使用「移入回收站」。运行中的会话不能永久删除，需先停止任务或等待结束。
- **通知历史只保存在本机**：记录存于 `localStorage`（默认保留 30 天、最多 500 条，可在通知管理页调整或关闭），清理站点数据会一并清除。
- **快捷键可能被宿主占用**：快速跳转默认 `Ctrl+Alt+K`（macOS `⌘+Option+K`）；Web 端该组合被占用时会自动改用 `Ctrl+Alt+J`，也可在设置页的「快捷键」行直接录制新键位。工具栏按钮不受影响。
- **插件兼容徽标只针对本插件**：插件页的「兼容性」基于 DSH 管家的 `engines.dsh` 判断；其他插件未声明 `engines` 时显示「未声明」或「未知」，仅表示无法判断，不代表不能运行。
- **插件已更名**：原名 `dsh-keeper-plugin`，现已更名为 `dsh-omni-keeper`（中文名仍为「DSH 管家」），请及时迁移到最新版本，旧版本后续不再维护。

## 更新日志

### 0.6.4 - 2026-12-20
**新增**

- 新增防休眠设置，可在生成回复时或应用运行期间阻止系统进入睡眠。

**优化**

- 优化恢复入口的按钮文案。
- 优化通知页音量输入框样式，与自动整理的大小阈值输入框保持一致。
- 优化辅助文字颜色，通知页小字、会话列表元信息、插件版本与标签统一为更浅一档。
- 优化禁用状态按钮的文字与图标颜色，与不可卸载提示保持一致。

**修复**

- 修复插件检查更新按钮点击后弹出默认提示问题。

更早版本见 [CHANGELOG.md](https://github.com/swrabbit/dsh-omni-keeper/blob/main/CHANGELOG.md) 与 [GitHub Releases](https://github.com/swrabbit/dsh-omni-keeper/releases)。

## 反馈

- Issue：<https://github.com/swrabbit/dsh-omni-keeper/issues>
- 插件市场：已收录到 [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) 索引，
  可在 DSH 插件市场搜索「DSH 管家」或 [`dsh-omni-keeper`](https://github.com/swrabbit/dsh-omni-keeper)；也欢迎在收录仓库点个 Star ⭐。

## License

[MIT](https://github.com/swrabbit/dsh-omni-keeper/blob/main/LICENSE) © 2026 supaleyer
