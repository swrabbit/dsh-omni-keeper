# 发版流程

0.5.0 起按这份流程执行。步骤里的版本号换成目标版本即可。

## 前置条件

- 当前在 `main`，工作区干净（`git status` 无改动）
- `npm run typecheck`、`npm test`、`npm pack --dry-run` 全绿
- npm 线上版本低于目标版本（`npm view dsh-omni-keeper version --registry=https://registry.npmjs.org`）

## 1. 准备更新日志

CHANGELOG 顶部必须存在 `## [未发布]` 节，否则 `release:prepare` 会直接报错退出。

- 顺序固定：新增 → 优化 → 修复 → 变更
- 每条一句话写清做了什么和效果，不罗列毫秒数、像素值、文件名等实现细节
- README 的 `### 未发布` 与 CHANGELOG 内容保持一致，两边子标题格式不同：README 用 `**新增**`，CHANGELOG 用 `### 新增`

## 2. 写入版本号

```sh
npm run release:prepare -- 0.5.0 --dry-run   # 先预演，看会改哪几个文件
npm run release:prepare -- 0.5.0
```

脚本自动改五处：`package.json`、`src/shared/constants.ts` 的 `PLUGIN_VERSION`、`src/client/views/settings.ts` 的兜底版本、README 的 `### 未发布` 标题、CHANGELOG 的 `## [未发布]` 标题。

写完会自动跑 `typecheck` → `npm test` → `npm pack --dry-run`，任一步失败会把已改文件回滚。

## 3. 手工收尾

- README 只保留最新一个版本节，删掉上一版本节（CHANGELOG 保留全量历史）
- 跑一次 `node scripts/format-blank-lines.mjs --check`

## 4. 提交、打标、推送

```sh
git add -A
git commit -m "chore: release 0.5.0"
git tag v0.5.0
git -c http.proxy=http://127.0.0.1:7897 -c https.proxy=http://127.0.0.1:7897 push origin main v0.5.0
```

tag 与 Release 标题都带 `v` 前缀。推送需要代理，漏了会卡住。

## 5. npm 发布

必须在**自己的终端**里跑，这一步非交互环境做不了：npm 要靠浏览器授权完成 2FA，后台调用拿不到授权链接。

```sh
cd C:\Users\WangLei\Documents\deepseek-harness\dsh-plugin-dev\dsh-omni-keeper
npm publish --access public --registry=https://registry.npmjs.org
```

正常表现：先 `prepack` 触发一次 build，列出 35 个文件，然后打印一个 `https://www.npmjs.com/auth/cli/...` 链接，点开在浏览器确认即完成。

要点：

- 不要加 `--otp`，账号没有 6 位口令，走的是浏览器授权
- `--registry` 必须显式指定，默认源是 npmmirror，会认证失败
- 报 `You cannot publish over the previously published versions` 说明已经发过，属于成功，不是错误

## 6. 创建 GitHub Release

没装 `gh`，用 API 建。token 直接从 git 凭据里取，不要写进脚本或提交：

```powershell
$cred=@{}; "protocol=https`nhost=github.com`n`n" | git credential fill |
  ForEach-Object { $kv = $_ -split '=',2; if ($kv.Count -eq 2) { $cred[$kv[0]] = $kv[1] } }
$payload = @{ tag_name='v0.5.0'; target_commitish='main'; name='v0.5.0'; body=$md; draft=$false; prerelease=$false } |
  ConvertTo-Json -Depth 5
$h = @{ Authorization="token $($cred['password'])"; 'User-Agent'='dsh-omni-keeper-release' }
Invoke-RestMethod -Method Post -Uri 'https://api.github.com/repos/swrabbit/dsh-omni-keeper/releases' `
  -Headers $h -Body ([Text.Encoding]::UTF8.GetBytes($payload)) `
  -ContentType 'application/json; charset=utf-8' -Proxy 'http://127.0.0.1:7897'
```

正文取 CHANGELOG 当版内容，开头加一句兼容性结论。发版前先确认 tag 已在远端，否则 API 会因为找不到 ref 失败。

## 7. 发版后校验

直查 registry，确认 `latest` 指向新版本：

```powershell
Invoke-RestMethod -Uri 'https://registry.npmjs.org/dsh-omni-keeper/latest' -TimeoutSec 25
Invoke-RestMethod -Uri 'https://registry.npmjs.org/dsh-omni-keeper/0.5.0' -TimeoutSec 25
```

校验点：`version` 正确、`_npmUser` 是自己、`dist.integrity` 与本地 `npm pack` 输出一致、`dist.tarball` 可下载且解包 35 个文件。

## 8. 已知坑

| 现象 | 原因 | 处理 |
|---|---|---|
| `ENOENT ... package.json` | 在仓库外的目录执行 | `cd` 到仓库根目录 |
| `ENEEDAUTH` / `401 Unauthorized` | 默认 registry 是镜像，或读的是别的 `.npmrc` | 显式 `--registry=https://registry.npmjs.org`；必要时 `--userconfig="C:\Users\WangLei\.npmrc"` |
| `EOTP` | 在无 TTY 的环境里调用，拿不到浏览器授权链接 | 换到自己的终端执行 |
| `notarget: version that doesn't exist` | 本地 npm 元数据缓存还停在旧版本 | 加 `--prefer-online` 重试 |
| push 卡住不返回 | 未走代理 | 加 `-c http.proxy=http://127.0.0.1:7897 -c https.proxy=http://127.0.0.1:7897` |

## 9. 市场条目

版本号不用手工改，索引仓库会自动从 npm 抓取。只有描述需要更新时才动：

- 改本地 `docs/market/swrabbit__dsh-omni-keeper.yml`
- 向 `awesome-dsh-plugin/awesome-dsh-plugin` 提 PR：只改自己那条、不手改 README、一个 PR 最多 3 条、description 里含「冒号加空格」必须加引号
- PR 被打回就在同一分支 push 修正，不重开 PR

## 10. 分支约定

- `main`：主干，日常开发在这里
- 发版前如需保留旧版本，从当时的 `main` 拉 `legacy/X.Y.Z` 分支并推送
- 迁移类大改可另开特性分支，合入时用 fast-forward 快进到 `main`，保持线性历史

## 检查清单

- [ ] CHANGELOG 有 `## [未发布]`，顺序与文案符合规则
- [ ] `release:prepare` 跑完无报错，五个文件都已更新
- [ ] README 只剩最新版本节
- [ ] `format-blank-lines --check` 通过
- [ ] `chore: release X.Y.Z` 已提交，`vX.Y.Z` 已打并推送
- [ ] npm 发布成功，`latest` 已指向新版本
- [ ] GitHub Release 已创建，标题带 `v`
- [ ] 直查 registry 校验 version、integrity、文件数
