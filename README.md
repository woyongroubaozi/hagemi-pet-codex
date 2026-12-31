# 哈基米 Codex · Hagemi Pet for Codex

Windows x64 桌面伙伴。哈基米会根据本机 Codex 的任务、子代理和审批状态变换动作。支持中英文、两套服装、鼠标互动、额度显示、聊天与可选 AI 吐槽。

[下载 v1.0.0](https://github.com/woyongroubaozi/hagemi-pet-codex/releases/tag/v1.0.0) · [更新日志](CHANGELOG.md) · [来源与授权](NOTICE.md)

基于 [KCFindstr 的 Hagemi Pet for Antigravity](https://github.com/KCFindstr/hagemi-pet-agy) 0.2.10 的非官方适配，由 woyongroubaozi 维护。与 OpenAI、Google 或原作者无官方隶属或背书关系。

## 选一个版本

请使用 Windows 10/11 x64，先安装并登录 Codex 桌面客户端。两个版本都包含 Node.js 和 Electron，无需 Antigravity、npm 或管理员权限。GitHub 自动生成的 Source code 压缩包仅供开发。

| 下载文件 | 适合场景 | 数据位置 |
| --- | --- | --- |
| HagemiCodex-Setup-1.0.0-x64.exe | 日常使用、随客户端启动 | %LOCALAPPDATA%\HagemiCodex\data |
| HagemiCodex-Portable-1.0.0-x64.zip | 免安装体验 | 解压目录的 data 子目录 |

发行文件未做代码签名。请从本仓库 Releases 下载，在 PowerShell 运行 `Get-FileHash .\文件名 -Algorithm SHA256`，对照 SHA256SUMS.txt。校验不一致请勿运行。

### 安装版

1. 双击安装程序，选择是否在登录时启用联动、是否注册审批提醒。默认启用联动，审批 Hook 默认关闭。
2. 从桌面打开“哈基米 Codex”，也可从开始菜单选择“Codex 与哈基米一起启动”。程序安装到 `%LOCALAPPDATA%\Programs\HagemiCodex`。
3. 联动程序跟随当前 Windows 会话的 Microsoft Store 版 Codex。最小化或关闭到托盘时继续工作，完全退出客户端后桌宠退出。手动退出桌宠后，下一次启动客户端才会自动拉起。可在任务管理器的“启动应用”禁用联动。
4. 安装包不覆盖没有卸载器的开发版。升级或卸载前请从托盘退出桌宠，再在任务管理器结束 HagemiFollow.exe。通过 Windows“已安装的应用”卸载，个人设置保留。安装过 Hook 时请使用安装时相同的 CODEX_HOME。

### 便携版

将整个 ZIP 解压到有写权限的独立文件夹，双击 HagemiCodex.exe。保留 portable.flag 和 runtime 目录。默认不创建快捷方式、不注册 Hook、不设置开机启动。退出后即可移走文件夹。使用过的 data 包含私人数据，分享时请发送原始 ZIP。两个版本共用单实例限制。

## 审批提醒

安装时选中审批提醒后，程序会在 CODEX_HOME（默认用户目录下的 .codex）备份已有 hooks.json，并追加 PermissionRequest、PostToolUse 两项异步观察器。请在 Codex CLI 运行 `/hooks`，检查指向安装目录 sidecars/pet/approval-hook.mjs 的两项后自行信任。不会自动信任、批准或拒绝任何操作。

需要补装或移除时，在安装目录打开 PowerShell，运行 `.\node.exe .\packaging\hooks.mjs install` 或将 install 换成 remove。手动补装的 Hook 请在卸载前手动移除。若路径包含特殊 shell 字符或配置不是有效 JSON，注册可能失败，其他基本功能仍可使用。

桌宠按会话聚合请求，过滤 guardian 审核。收到明确人工信号时提醒，未知请求等 5 秒再确认。自动转人工取决于客户端记录的事件和时序，相同命令并发时可能误判。允许后通常在工具完成或轮次结束时恢复。请始终以 Codex 实际审批界面为准。

## 操作和隐私

- 右键角色或托盘图标打开设置、聊天或退出。Ctrl+Alt+J 显示或隐藏，冲突时尝试 Ctrl+Alt+Shift+J。
- 只读监测本机 Codex 会话日志，展示最近活跃任务。日志格式、CLI 版本或登录状态会影响额度及状态识别。找不到 CLI 时请先打开 Codex，再重启桌宠，或将 codex.exe 加入 PATH。
- 自动 AI 吐槽默认关闭。聊天、主动发图和开启的吐槽会使用所选服务及其额度。选择标题或片段后，相应上下文可能随请求发送给模型。截图仅在主动请求时发送。
- 自填 API 密钥可能以明文保存在设置中，建议使用 HAGEMI_CODEX_API_KEY 环境变量。请勿上传 data、日志、配置或 Hook 备份。

## 从源码构建

使用干净的源码目录、Windows x64、PowerShell 7、.NET Framework 4.8 和 [Node.js 24.20.0 x64](https://nodejs.org/dist/v24.20.0/win-x64/node.exe)。将 node.exe 放入 PATH。准备独立工具目录 tools，放入以下文件。

- [Electron 45.6.2 win32 x64](https://github.com/electron/electron/releases/download/v45.6.2/electron-v45.6.2-win32-x64.zip) 保存为 electron.zip。
- [Node.js 许可文件](https://raw.githubusercontent.com/nodejs/node/v24.20.0/LICENSE) 原样保存为 LICENSE。
- [NSIS 3.0.4.1](https://github.com/electron-userland/electron-builder-binaries/releases/download/nsis-3.0.4.1/nsis-3.0.4.1.7z) 解压至 tools\nsis，确保存在 Bin\makensis.exe。

```powershell
node --test --test-timeout=15000 "test/*.test.mjs"
.\packaging\build.ps1 -Tools ..\tools -Output ..\dist-1.0.0
```

输出目录必须尚不存在。脚本校验运行时，重新编译三个启动器，生成安装包、便携包与校验清单。测试使用 Git、本地回环端口和临时目录。

## 授权

代码采用 [MIT](LICENSE)，保留 KCFindstr 版权声明。角色原画及其衍生素材来自 [CrossPet](https://github.com/lokicorvus/crosspet)，采用 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)。含这些素材的版本仅供非商业分享，须署名、标注修改并按相同条款共享改编美术。更多贡献者、修改和第三方许可见 [NOTICE.md](NOTICE.md)。
