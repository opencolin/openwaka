<div align="center" id="openwaka">

# <img src="apps/web/app/icon.svg" width="40" height="40" align="absmiddle" alt=""> OpenWaka<br><sub><sup>Viktor 的开源替代方案</sup></sub>

你好，我是 Waka，你们团队的 AI 员工。把我加到常用的聊天应用里，接上你们的工具。<br>
告诉我你想要什么结果，剩下的交给我。完成后，我会把成果发回这段对话。

https://github.com/user-attachments/assets/55673b83-56bd-462c-9376-cb94fe657dba

如果我帮上了忙，请[**给我点个 Star ⭐**](https://github.com/openwaka/openwaka)。这对我真的很有帮助！

<a href="https://discord.gg/2gqB7tdAzh"><img src="docs/media/join-discord-zh.svg" width="200" height="44" alt="加入 Discord"></a>&nbsp;&nbsp;<a href="https://openwaka.com/deploy?utm_source=github&amp;utm_medium=readme&amp;utm_campaign=launch&amp;utm_content=zh-CN"><img src="docs/media/deploy-vercel-zh.svg" width="200" height="44" alt="部署到 Vercel"></a>

[体验 OpenWaka](https://openwaka.com/login) · [快速开始](#如何雇用一名-ai-员工) · [用 Docker 运行](#用-docker-compose-运行) · [文档](#文档导航) · [应用集成](#1700-个应用集成) · [English](README.md) · [Português (Brasil)](README.pt-BR.md) · [Deutsch](README.de.md)

[![License](https://img.shields.io/badge/license-OpenWaka_License-blue)](#许可证)
[![Release](https://img.shields.io/github/v/release/openwaka/openwaka?sort=date&display_name=tag&label=release)](https://github.com/openwaka/openwaka/releases)
[![CI](https://github.com/openwaka/openwaka/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/openwaka/openwaka/actions/workflows/ci.yml)
[![GitHub Discussions](https://img.shields.io/github/discussions/openwaka/openwaka?logo=github&label=discussions)](https://github.com/openwaka/openwaka/discussions)
[![Follow on X](https://img.shields.io/badge/follow-%40openwaka-000?logo=x)](https://x.com/openwaka)

</div>

## 为什么选择 OpenWaka？

- **一个团队一个 AI 员工，而不是每人一个机器人。** 技能、文档、文件和已接入的应用配置一次，所有成员的对话都能用上。
- **对话各归各人。** 每个成员单独和 Waka 对话。聊天记录不会跨成员、跨团队，同一个 Slack 讨论串里也一样。
- **难以撤销的事先问你。** 发送、发布、删除、付款和周期任务，都要成员在对话里批准（[哪些操作需要批准](docs/security.md#actions-that-need-a-members-approval)）。

从智能体的决策逻辑到团队使用的控制台，你都可以查看源码、按需修改，再[部署到自己的 Vercel 账户](#在-vercel-上部署)。

| 对比项 | OpenWaka | Viktor |
| --- | --- | --- |
| **费用** | **开源 · 单团队自托管授权费 $0**，适用 [OpenWaka 许可证](#许可证)。 | 提供免费版。付费 Team 套餐每月 50 美元起（含 20,000 点团队共享额度），另提供每月 100 美元（40,000 点）等更高档位。 |
| **源码与部署** | 直接 Fork 仓库，修改智能体和控制台，自行部署。 | 在 Viktor 的托管服务中创建工作区。 |
| **市场调研** | 结合自家销售数据和 [6,000+ 个外部数据 API](#6000-个外部数据-api)，分析竞品价格、广告素材和搜索需求。 | 搜索网页，并使用已连接的业务应用开展调研。 |
| **应用集成** | 通过 [OpenConnector](https://github.com/oomol-lab/open-connector) 接入 [1,700+ 个应用](#1700-个应用集成)，以及团队添加的任意远程 MCP 服务。 | 9,800+ 个集成。 |
| **聊天渠道** | 网页、Slack、WhatsApp、Telegram 和 iMessage | 网页、Slack、Microsoft Teams、Discord 和邮件 |

<sub>自托管的基础设施和模型用量另计。使用前端需保留品牌和版权信息，同一部署服务多个团队需另获商业授权。Viktor 的信息来自 2026 年 12 月的 viktor.com；产品名称归各自所有者。</sub>

## 为使用 <img src="docs/media/chat-apps.svg" width="84" height="24" align="absmiddle" alt="Slack、WhatsApp 和 Telegram"> 的团队而建

在 Slack 讨论串里 @Waka，或在 WhatsApp、Telegram、iMessage 上私信 Waka。任务完成后，Waka 会把结果发回原来的对话。

- **创始人和运营负责人**在周一开会前就能看到上周的回款和支出。
- **电商和客服团队**在回复客户前可以查到订单、退货政策和过往沟通记录。
- **广告投放和增长团队**复盘自家广告表现时，也能对照竞品的素材和优惠。
- **销售团队**每天都能看到优先跟进的客户名单和推荐理由。
- **代理商和客户经理**能把签约时的承诺整理成交付计划，列明负责人和截止日期。

<p align="center">
  <img src="docs/images/demo.webp" width="800" alt="动画示例：Mia 在 Slack 里批准后，Waka 把门店报告发邮件出去；在 WhatsApp 里回答竞品广告问题并附上表格；在 Telegram 里创建每周一的报告任务，成员点一下就批准">
  <br><sub>示例对话，来自 openwaka.com 首页</sub>
</p>

| | 网页聊天 | Slack | WhatsApp | Telegram | iMessage |
| --- | --- | --- | --- | --- | --- |
| 配置 | 无需配置 | 团队管理员点 **Add to Slack** | 部署接入一个 Meta Cloud API 号码 | 部署添加一个机器人 token | 部署接入一条 Linq 或 Photon 线路 |
| 成员怎么加入 | 登录控制台 | 按已验证邮箱匹配；工作区正式成员首次发消息时自动加入 | 一次性绑定码 | `/start` 绑定码 | 一次性绑定码，再回复“是”或 YES |
| 在哪里问 | 自己的对话 | 私信、频道里 @，以及 Waka 跟随的讨论串里直接回复 | 私聊 | 私聊 | 私聊 |
| 回复方式 | 流式输出 | 完成后发送 | 完成后发送 | 实时草稿，再发最终消息 | 完成后发送 |
| 审批方式 | 复选框和按钮 | Block Kit 按钮 | 回复数字选项 | 内联按钮 | 回复数字选项 |

文件收发、WhatsApp 24 小时窗口外的定时结果等细节见[聊天渠道](docs/channels.md)。

### WhatsApp AI 政策

自托管者在启用 WhatsApp 前，须自行确认 Meta 的 [WhatsApp 商业解决方案条款](https://www.whatsapp.com/legal/business-solution-terms)允许在每个服务市场运营自己的 AI 助手。OpenWaka 默认按发送者所属国家判断，允许欧盟各国、冰岛、列支敦士登、挪威、巴西和土耳其的用户使用 AI 聊天。设置 `WHATSAPP_AI_REGION_RESTRICTION=false`（不区分大小写）可关闭地区检查。[市场名单及单个号码的例外设置](docs/channels.md#ai-region-allow-list)

## Waka 能帮你做什么？

可以先在[网页聊天](docs/channels.md#web-chat)里提问或上传文件。成员可以在[聊天应用](docs/channels.md#chat-apps-page)中绑定 WhatsApp、Telegram 或 iMessage，管理员可以为团队接入 Slack。

<table width="100%">
  <thead>
    <tr><th align="left" width="34%">场景与功能</th><th align="left">可以直接发给 Waka 的提示词</th></tr>
  </thead>
  <tbody>
    <tr>
      <td><strong>跟进 Slack 讨论</strong><br><sub><a href="docs/channels.md">聊天</a> · <a href="docs/scheduled-tasks.md">定时任务</a></sub></td>
      <td>总结这个讨论串，列出每个人答应做的事和还没定下来的问题。明天上午 10 点在这里提醒我跟进。</td>
    </tr>
    <tr>
      <td><strong>周一经营报告</strong><br><sub><a href="docs/scheduled-tasks.md">定时任务</a> · <a href="docs/integrations.md#setup">应用集成</a></sub></td>
      <td>每周一纽约时间上午 9 点，汇总上周的 Stripe 回款和 Google Ads 广告支出，与前一周对比。把结果发回这个 Slack 讨论串，附上明细表。</td>
    </tr>
    <tr>
      <td><strong>广告投放复盘</strong><br><sub><a href="docs/agent.md#files-and-sandbox">文件与沙盒</a> · <a href="#1700-个应用集成">Google Ads</a></sub></td>
      <td>在沙盒里运行脚本，把这份 Google Ads CSV 和团队文件里上周的报表按广告系列匹配。标出花费上升、点击量下降的广告，把对比表发给我。</td>
    </tr>
    <tr>
      <td><strong>竞品调研</strong><br><sub><a href="docs/architecture.md#published-docs">文档</a> · <a href="#6000-个外部数据-api">外部数据</a></sub></td>
      <td>对比耐克和阿迪达斯在美国销售的跑鞋，把价格、广告优惠和买家投诉更新到团队的竞品文档里。每项附上来源，再把新版导出为 PDF 发给我。</td>
    </tr>
    <tr>
      <td><strong>销售线索筛选</strong><br><sub><a href="docs/agent.md#files-and-sandbox">文件与沙盒</a> · <a href="#6000-个外部数据-api">公司数据</a></sub></td>
      <td>这份 CSV 里有哪些公司向加拿大独立零售商供货？每家附一个来源。给最值得联系的三家各写一封邮件，把名单和草稿存到我的个人文件里。</td>
    </tr>
    <tr>
      <td><strong>退货工单处理</strong><br><sub><a href="docs/integrations.md#setup">应用集成</a> · <a href="docs/security.md#actions-that-need-a-members-approval">操作审批</a></sub></td>
      <td>把周末收到的 Zendesk 工单和 Shopify 订单匹配起来，按退货政策起草回复，标出例外情况。等我确认后再发送。</td>
    </tr>
    <tr>
      <td><strong>复用项目启动流程</strong><br><sub><a href="docs/skills.md">团队技能</a> · <a href="docs/architecture.md#published-docs">文档</a></sub></td>
      <td>把这次项目启动的步骤保存为团队技能。以后接到新客户时，读取签约方案，生成包含负责人和截止日期的 30 天计划，发布为团队文档。</td>
    </tr>
  </tbody>
</table>

管理员可以把对话中的步骤保存为[团队技能](docs/skills.md#creating-and-changing-skills)，也可以上传技能包或从公开仓库安装。文档创建者和管理员可以选择仅团队可见或公开分享，并能[恢复历史版本](docs/architecture.md#published-docs)。

### 团队功能

- **[操作审批](docs/security.md#actions-that-need-a-members-approval)** — 对外发送和破坏性的连接器操作、非只读的 MCP 工具、超出预算的付费查询、大多数新建的定时任务，以及会话花费达到上限，都会等成员批准。定时任务运行时无法批准，这类操作会被拒绝。
- **[内置技能](docs/skills.md#waka-provided-skills)** — Word、Excel、PowerPoint 和 PDF，以及广告库、亚马逊类目、B2B 线索、红人外联、竞品网站、关键词、社媒趋势、需求信号、用户评价、账号追踪、中文社媒内容和 AI 搜索可见度等调研。
- **[记忆](docs/agent.md#conversation-memory)** — 团队、个人和频道记忆：一个成员教会 Waka 的事能帮到全队，个人信息不会外泄。
- **[模型](docs/deploy/env.md)** — Vercel AI Gateway 上的任意模型，用 `WAKA_MODEL` 设置，默认 Claude Sonnet 5.5。
- **[团队](docs/auth-and-teams.md)** — 管理员可以邀请成员、分配角色，并通过[自定义 MCP 服务](docs/integrations.md#custom-mcp-servers)接入内部工具。部署时可配置[登录方式](docs/auth-and-teams.md#sign-in-methods)。
- **[额度](docs/billing.md)** — 启用计费后，成员可以在账单页查看团队共享的预付余额和用量。配置 Stripe 后，管理员可以为团队充值。
- **[多语言控制台](knowledge/locales/zh/console-overview.md)** — 在个人资料中选择英文、简体中文、巴西葡萄牙语或德语。Waka 会按你最近一条消息的语言回复。

<details>
<summary><strong>查看网页聊天、定时任务和审批截图</strong></summary>

<p align="center">
  <img src="docs/images/web-chat.png" width="860" alt="网页聊天：Waka 回答订单问题，下方是定时任务发来的结果" />
</p>

<table>
  <tr>
    <td width="55%"><img src="docs/images/scheduled-tasks.png" alt="定时任务页面上的三个任务" /></td>
    <td width="45%"><img src="docs/images/approval.png" alt="审批示例：Waka 先把 30 个已下架商品导出到表格存档，等 Mia 确认后再删除" /></td>
  </tr>
  <tr>
    <td align="center"><sub>定时任务</sub></td>
    <td align="center"><sub>破坏性操作前的审批（示例）</sub></td>
  </tr>
</table>

</details>

## 应用与数据生态

### 1,700+ 个应用集成

连接团队日常使用的 14 类应用。Waka 可以从 Shopify 查订单，在 Stripe 核对回款，再把周报发回 Slack。每个账号都可以选择仅自己使用或与团队共享。

[![一条周报提示词通过 Waka 连接电商、财务、营销、数据分析等 14 类应用，图中展示了 56 个应用示例。](docs/media/app-integrations-zh.svg)](docs/media/app-integrations-zh.svg)

应用集成由 [OOMOL](https://oomol.com) 开源的连接器网关 [OpenConnector](https://github.com/oomol-lab/open-connector) 提供。OpenWaka 使用 OOMOL 的托管服务，自托管时需要 OOMOL API key（见[连接器配置指南](docs/integrations.md#setup)）。可用操作取决于账号权限。数量来自 [OOMOL 应用目录](https://oomol.com/apps)。

### 6,000+ 个外部数据 API

在同一段对话里完成市场调研。让 Waka 对比 Amazon 上的商品价格，查找 Meta 广告库里的优惠，再看看 Reddit 上的买家评价。每条结论都可以要求附上来源链接。

[![一条竞品调研提示词连接 12 类外部数据，图中展示了搜索、广告、评价、公司信息和公共记录等 48 个数据源示例。](docs/media/data-sources-zh.svg)](docs/media/data-sources-zh.svg)

自托管时，设置 `AISA_API_KEY`（见[环境变量](docs/deploy/env.md)）即可启用外部数据工具。数量来自 [AIsa 目录](https://aisa.one/catalog/connectors)的 Data 分类。

## 如何雇用一名 AI 员工

| 你的目标 | 从这里开始 |
| --- | --- |
| 直接交给 Waka 第一个任务 | [**免费使用 OpenWaka →**](https://openwaka.com/login) 登录后打开网页聊天即可，托管和更新由 OpenWaka 负责。 |
| 给团队部署自己的开源版 | [**在 Vercel 上部署**](#在-vercel-上部署)，获得团队可访问的线上地址，自行管理代码、存储和配置。 |
| 在自己的机器上试用完整的一套服务 | [**用 Docker Compose 运行**](#用-docker-compose-运行)，一条命令启动应用、数据库、存储和沙盒。 |

### 在 Vercel 上部署

开源版目前只支持在 Vercel 上运行生产环境。可以直接从 GitHub 部署，无需先在本地运行。

[![Deploy with Vercel](https://vercel.com/button)](https://openwaka.com/deploy?utm_source=github&utm_medium=readme&utm_campaign=launch&utm_content=zh-CN)

1. **创建项目。** 选择 Vercel 团队和 Git 账号，Vercel 会复制仓库。将 **Root Directory** 保持为 `apps/web`，勾选 **Include files outside the root directory in the Build Step**。
2. **连接数据库和存储。** 按提示从 Vercel Marketplace 添加 Neon Postgres 和 Amazon S3，它们会提供构建所需的环境变量。
3. **创建管理员账号。** 构建时会自动执行数据库迁移。完成后打开生产环境网址，用密码注册。第一个账号会成为团队管理员。
4. **启用 AI 回复。** 确保 Vercel 团队有足够的 AI Gateway 额度。新账号需要先在 **AI Gateway** 添加付款卡。项目通过 OIDC 认证，无需填写 `AI_GATEWAY_API_KEY`。
5. **发送第一条消息。** 打开 `/chat` 即可对话。也可以接入 Slack、Telegram、iMessage 或 [WhatsApp](#whatsapp-ai-政策)，并[配置邮件服务](docs/deploy/self-host-on-vercel.md#set-up-email)来发送登录验证码和团队邀请。

[完整部署指南](docs/deploy/self-host-on-vercel.md) · [在 Wasmer 上部署](https://openwaka.com/deploy/wasmer?utm_source=github&utm_medium=readme&utm_campaign=launch&utm_content=zh-CN) · [环境变量](docs/deploy/env.md)

### 用 Docker Compose 运行

在自己的机器上试用 OpenWaka，最简单的方式是使用 [Docker Compose](docker/docker-compose.yaml)。它会一起启动应用、PostgreSQL、兼容 S3 的存储和 Waka 的沙盒，不需要再安装别的东西。

> 开始之前，请确认你的机器已经具备：
>
> - [Docker](https://docs.docker.com/get-docker/)（守护进程已启动）和 [Docker Compose](https://docs.docker.com/compose/install/) 2.24 或更新版本
> - 大约 10 GB 的可用磁盘空间
> - 一个 [Vercel AI Gateway API 密钥](https://vercel.com/docs/ai-gateway)，用于 AI 回复

```bash
git clone https://github.com/openwaka/openwaka.git
cd openwaka/docker
cp .env.example .env          # 填入 AI_GATEWAY_API_KEY
docker compose up -d
docker compose logs -f web    # 等待出现 "start OpenWaka"
```

首次启动要构建镜像和 Waka 的沙盒，需要几分钟。服务启动后，打开 [http://localhost:3000/login](http://localhost:3000/login)，用密码注册。第一个账号会成为团队管理员。密钥由这套服务自己生成，不需要其他配置。

配置项、各项服务和限制见 [Docker Compose 指南](docker/README.md)。遇到问题，可以在 [GitHub Discussions](https://github.com/openwaka/openwaka/discussions) 或 [Discord](https://discord.gg/2gqB7tdAzh) 提问。

> 这套服务用于试用和评估。生产环境请[在 Vercel 上部署](#在-vercel-上部署)。如果想为 OpenWaka 贡献代码或做二次开发，请参阅[从源码运行的说明](CONTRIBUTING.md#set-up)（英文）。

## 文档导航

[快速上手](knowledge/locales/zh/getting-started.md)提供中文说明，技术文档为英文。

| 你想做什么 | 相关文档 |
| --- | --- |
| 邀请团队使用 | [产品文档](https://openwaka.com/zh/docs) · [聊天渠道](docs/channels.md) · [账号与团队权限](docs/auth-and-teams.md) |
| 设置自动化任务 | [应用集成与 MCP](docs/integrations.md) · [技能](docs/skills.md) · [定时任务](docs/scheduled-tasks.md) |
| 管理部署 | [Vercel 部署](docs/deploy/self-host-on-vercel.md) · [Docker Compose](docker/README.md) · [环境变量](docs/deploy/env.md) · [计费](docs/billing.md) |
| 了解数据访问范围 | [安全与审批](docs/security.md) · [隐私与遥测](docs/privacy.md) · [可观测性](docs/observability.md) |
| 参与开发 | [CONTRIBUTING.md](CONTRIBUTING.md) · [架构](docs/architecture.md) · [智能体与沙盒](docs/agent.md) · [测试](docs/testing.md) · [AGENTS.md](AGENTS.md) |

## 常见问题

### 为什么只支持 Vercel？可以用 Docker 或 VPS 部署吗？

Docker 适合[本地开发](CONTRIBUTING.md#set-up)，也可以用 [Docker Compose](#用-docker-compose-运行) 在一台机器上试用完整的一套服务。生产环境依赖 Vercel 的多项服务。[Eve](https://www.npmjs.com/package/eve) 通过 Vercel Workflow 持久化每轮对话，并使用 Vercel Schedules 调度定时任务。迁移到其他平台还需要解决[沙盒文件挂载](apps/web/agent/sandbox.ts)、AI Gateway 和 S3 的认证问题。目前没有支持其他生产环境的计划。如有需要，欢迎提交 Issue 或发起讨论。

<details>
<summary><strong>对比 Vercel 生产环境和本地开发环境</strong></summary>

| 服务 | Vercel 生产环境 | 本地开发环境 |
| --- | --- | --- |
| 沙盒 | Vercel Sandbox 运行 `bash` 和文件工具，从 S3 挂载团队和成员文件。 | Docker 只提供 `/workspace`，不挂载这些文件。 |
| AI Gateway | 通过 OIDC 认证，`WAKA_MODEL` 指定网关中的模型。 | 需要 `AI_GATEWAY_API_KEY`，不支持直连模型厂商。 |
| OIDC | 用于访问 AI Gateway、获取 S3 的 AWS 角色，并识别决定任务调度频率的套餐。 | 不可用。 |
| 存储 | Amazon S3 保存团队和成员文件、技能以及已发布的文档。 | 使用本地目录，或通过 AWS 凭证连接开发环境的 S3 存储桶。 |
| 定时任务 | Vercel Schedules 定期检查任务，个人电脑关机也能运行。 | 仅在开发服务器运行期间执行。 |
| 登录保护 | BotID 检查和 WAF [按 IP 限流](docs/auth-and-teams.md#rate-limiting-and-bot-protection)。 | 不提供这些 Vercel 防护。 |

</details>

### 如何修复 S3 连接？

如果首次构建提示缺少 `WAKA_S3_*` 变量，可能是一键部署时遗漏了 `WAKA` 前缀。Neon 也会设置 `AWS_REGION`，导致 S3 存储桶未能关联项目。打开 **Vercel 控制台 → Storage → `aws-s3-*` → Connect Project**，将 **Connection Name** 设为 **`WAKA`**，再点击 **Redeploy**。[检查连接配置](docs/deploy/self-host-on-vercel.md#recover-an-existing-s3-connection)

### 为什么能打开控制台，Waka 却没有回复？

**用 Docker Compose 运行时**，检查 `docker/.env` 中的 `AI_GATEWAY_API_KEY`，然后重新运行 `docker compose up -d`。**从源码运行时**，检查仓库根目录 `.env` 中的这一项，然后重新运行 `pnpm dev:all`。**在 Vercel 上**，如果看到 “Waka’s AI needs a payment method before it can reply.”，请管理员在 **AI Gateway** 中添加付款卡并检查团队额度。

## 社区与贡献

- **提问和想法：** [GitHub Discussions](https://github.com/openwaka/openwaka/discussions)
- **和团队及其他用户聊天：** [Discord](https://discord.gg/2gqB7tdAzh)
- **报告 bug：** [GitHub Issues](https://github.com/openwaka/openwaka/issues)
- **动态：** [X](https://x.com/openwaka) 和 [LinkedIn](https://www.linkedin.com/company/openwaka/)

欢迎各种形式的贡献：

- **代码：** 先读 [CONTRIBUTING.md](CONTRIBUTING.md)（环境、命令和项目结构），再挑一个 [good first issue](https://github.com/openwaka/openwaka/issues?q=is%3Aissue%20state%3Aopen%20label%3A%22good%20first%20issue%22)。
- **技能：** 在 [`skills/`](skills) 下添加内置技能（[格式](docs/skills.md#format)）。
- **翻译：** 控制台文案在 [`apps/web/messages/`](apps/web/messages)，产品文档译文在 [`knowledge/locales/`](knowledge/README.md#translations)。

<a href="https://github.com/openwaka/openwaka/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=openwaka/openwaka" alt="OpenWaka 贡献者" />
</a>

## 致谢

感谢 [OOMOL](https://oomol.com) 开发的 [OpenConnector](https://github.com/oomol-lab/open-connector)，Waka 的[应用集成](#1700-个应用集成)由它提供。

## 安全

请通过 GitHub 的私密漏洞报告提交安全问题，流程见 [SECURITY.md](SECURITY.md)。不要在公开的 issue、discussion 或 PR 里报告。agent 受哪些限制见[安全概览](docs/security.md)。

## 许可证

OpenWaka 采用 [OpenWaka 许可证](LICENSE)：在 Apache License 2.0 基础上加了附加条件。简单说：

| 你想 | 是否允许 |
| --- | --- |
| 给自己的公司或团队使用，包括商业用途 | 允许 |
| 给每个客户单独部署一套，每套一个团队 | 允许 |
| 在一个部署里托管多个团队，比如做成多团队服务 | 需要 AIsa 的商业授权 |
| 去掉或修改控制台和网页聊天里的 Waka logo 或版权信息 | 需要 AIsa 的商业授权（使用网页前端时适用） |

如需商业授权，请联系 [developer@aisa.one](mailto:developer@aisa.one)。

参与贡献即表示你同意 AIsa 可以修改许可证，并可以商用你贡献的代码，包括用在其托管服务里。以 [LICENSE](LICENSE) 原文为准。第三方代码和素材保留各自的许可证，见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。

<div align="center">
<sub>由 <a href="https://aisa.one">AIsa</a> 打造。</sub>
</div>
