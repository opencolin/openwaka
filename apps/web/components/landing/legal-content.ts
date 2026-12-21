import { SECURITY } from "@/components/landing/security-content";
import type { Locale } from "@/lib/locale";

export type InfoPageId = "privacy" | "terms" | "support" | "security";

type InfoTable = {
  headers: readonly [string, string];
  rows: readonly (readonly [string, string])[];
};

type InfoSection = {
  id: string;
  heading: string;
  paragraphs?: readonly string[];
  bullets?: readonly string[];
  steps?: readonly { title: string; body: string }[];
  table?: InfoTable;
  qa?: readonly { q: string; a: string }[];
};

export type InfoDocument = {
  kicker: string;
  title: string;
  subtitle: string;
  updated?: string;
  tocTitle: string;
  contactCard?: {
    title: string;
    body: string;
    emailLabel: string;
    sla: string;
    ctaLabel: string;
    ctaHref: string;
  };
  sections: readonly InfoSection[];
  relatedTitle: string;
  related: readonly { href: "/privacy" | "/terms" | "/support" | "/security" | "/channels"; label: string }[];
};

export const LEGAL_ENTITY = "AIPay, Inc.";
export const LEGAL_ADDRESS = "1111B South Governors Avenue, Dover, DE 19904, USA";
export const SUPPORT_EMAIL = "developer@aisa.one";
export const PRIVACY_EMAIL = "privacy@aisa.one";
export const AISA_CONTACT_URL = "https://aisa.one/contact";

const PRIVACY_TRANSLATED: Record<Exclude<Locale, "de">, InfoDocument> = {
  en: {
    kicker: "Legal",
    title: "Privacy Policy",
    subtitle:
      "How AIPay, Inc. (dba AIsa) collects, uses, stores, and deletes information when your team uses the hosted Waka service at openwaka.com and the Waka Slack App.",
    updated: "Last updated: December 19, 2026",
    tocTitle: "On this page",
    sections: [
      {
        id: "scope",
        heading: "1. Overview & Scope",
        paragraphs: [
          "This Privacy Policy applies to the hosted Waka service operated by AIPay, Inc. (dba \"AIsa\", \"we\", \"us\", or \"our\") at openwaka.com, including the web console, the Waka Slack App, and connected messaging channels (WhatsApp and Telegram).",
          "OpenWaka is also available as self-hosted software. If your organization runs its own self-hosted deployment, that deployment administrator—not AIPay, Inc.—acts as the controller of your workspace data under their own privacy notice.",
        ],
      },
      {
        id: "information-we-collect",
        heading: "2. Information We Collect",
        bullets: [
          "Account and team information: your email address, display name, language and time-zone preferences, team memberships, and role (owner, admin, or member).",
          "Messages, files, and deliverables: prompts you send to Waka, files or voice notes you attach, files and documents Waka creates for your team, scheduled task definitions, and team/personal memory notes you ask Waka to remember.",
          "Connected integrations and billing: OAuth connection state for tools you explicitly connect through the console, plus subscription and usage credit records processed through Stripe when billing is enabled.",
          "Operational and security logs: request timestamps, webhook verification checks, error diagnostics, and usage telemetry needed to keep the service reliable and prevent abuse.",
        ],
      },
      {
        id: "slack-data-practices",
        heading: "3. Slack App Data Practices",
        paragraphs: [
          "When a Slack workspace administrator installs the Waka Slack App via OAuth, Waka receives a workspace-scoped bot token and processes only the Slack events required to respond to your team.",
          "Every incoming Slack webhook request is verified using Slack's v0 HMAC signature within a five-minute replay window. Requests without a valid signature or matching active installation are dropped.",
          "We request only the Slack bot scopes listed below:",
        ],
        table: {
          headers: ["Slack bot scope", "Why Waka uses it"],
          rows: [
            ["app_mentions:read, chat:write, assistant:write", "Receive @Waka mentions in channels, show turn status, and post replies or approval buttons back to the thread or DM."],
            ["channels:history, groups:history, im:history, mpim:history", "Read the thread or DM where a team member messages or @mentions Waka. In channels, Waka can also read recent messages and earlier threads from that same channel: when a member mentions it in a new message, or when a request needs earlier discussion."],
            ["channels:read, groups:read, im:read, mpim:read", "Read conversation details to determine who can see a reply and which memories Waka may use there."],
            ["files:read, files:write", "Read files a member shares with Waka in a prompt and upload requested deliverables (spreadsheets, PDFs, documents) back to the thread."],
            ["reactions:write", "Add a wave reaction when a member joins a Slack channel that Waka is in."],
            ["users:read, users:read.email", "Identify the Slack sender, block bot/external/deleted accounts, and match verified emails to your OpenWaka team membership."],
          ],
        },
        bullets: [
          "Encrypted token storage: Each workspace's Slack bot token is encrypted at rest in our PostgreSQL database before storage.",
          "Strict team isolation: Slack workspace data, files, and sessions are scoped to the connected OpenWaka team and never shared with other teams.",
          "No model training: We do not sell Slack workspace data and do not use your Slack messages or files to train foundation AI models.",
          "Disconnect and uninstall cleanup: Clicking Disconnect in OpenWaka Chat apps immediately deletes the encrypted bot token stored by OpenWaka and attempts to uninstall the app from Slack; receiving a Slack uninstall (app_uninstalled) or revocation (tokens_revoked) event likewise deletes the stored token and disconnects the workspace immediately. To purge remaining Slack-created member records or workspace history after uninstall, email privacy@aisa.one and we complete removal within 14 business days.",
        ],
      },
      {
        id: "other-channels",
        heading: "4. WhatsApp, Telegram & Web Chat",
        bullets: [
          "Web chat: Private 1:1 conversations per signed-in member per team, authenticated by your console session cookie.",
          "Telegram: Private 1:1 chats only, linked via a one-time hashed /start code that expires in 10 minutes. Unlinking immediately removes the binding and ends the channel session.",
          "WhatsApp: Private 1:1 chats via Meta's WhatsApp Business Cloud API, linked via a one-time hashed code. Unlinking or switching teams clears stored WhatsApp thread history. In accordance with Meta's AI provider rules, WhatsApp AI chat is available to numbers in the EU, EEA, Brazil, and Türkiye, and scheduled notifications follow WhatsApp's 24-hour customer service window.",
        ],
      },
      {
        id: "how-we-use",
        heading: "5. How We Use Information",
        bullets: [
          "Provide, operate, and maintain Waka's web console, chat apps, scheduled tasks, and connected tool executions.",
          "Authenticate users, enforce team permissions, and require explicit human confirmation before high-impact or irreversible outward actions (such as sending emails or destructive changes in connected tools).",
          "Meter credits and process subscriptions when billing is enabled.",
          "Monitor reliability, prevent abuse, and respond to support or legal requests.",
        ],
      },
      {
        id: "subprocessors",
        heading: "6. Service Providers & Sub-processors",
        paragraphs: [
          "We also measure product use by team to understand where setup fails and whether results reach users. These events can include team and account IDs, sign-in and invitation steps, feature use, connection and approval outcomes, file categories, task and delivery status, timing, usage limits and checkout stages. We exclude message text, filenames, search terms and credentials from these product events. Product analytics can run independently of agent traces.",
          "We work with vetted service providers under contractual confidentiality and data protection obligations to operate the hosted service and measure its use. openwaka.com sends agent operation traces to PostHog using the standard OpenTelemetry format: internal user, team and conversation IDs, channel, model, token usage, timings, status codes, and web-search queries with their source links and short excerpts. Conversation messages, files, and other tool inputs and outputs are not included, and links are stripped of tokens and credentials before export:",
        ],
        table: {
          headers: ["Provider", "Role"],
          rows: [
            ["Vercel", "Application hosting, serverless runtime, and edge delivery."],
            ["Neon / PostgreSQL", "Primary relational database storing team records, channel state, and encrypted credentials."],
            ["Amazon Web Services (S3)", "Encrypted private storage for workspace files, deliverables, and memory notes."],
            ["Resend", "Transactional sign-in verification codes and team invitation emails."],
            ["Stripe", "Subscription billing and payment processing (when billing is enabled)."],
            ["Dub", "When you follow a partner link, a first-party cookie remembers the click for up to 90 days. Dub uses referral details, your account ID, signup time, team creation and Stripe payment events to attribute commissions."],
            ["AI model providers & AIsa API", "Model inference and structured business data queries requested during a turn."],
            ["OOMOL Connector", "OAuth token management for third-party apps only when a member explicitly connects them."],
            ["Messaging platforms (Meta WhatsApp Business Cloud API, Telegram, Slack)", "Deliver messages on the chat channels your team links. Each platform also handles that data under its own terms and privacy policy."],
            ["PostHog", "Agent operation traces and product analytics, including account ID, email, sign-up method and payment details (invoice ID, amount, currency and type)."],
            ["Google Ads or Meta Ads via PostHog", "If you allow it, a first-party cookie saves the ad click ID and landing time. For up to 90 days we can match your sign-up, new subscription and manual top-ups to the ad and send these conversions to the platform named in the prompt. For Meta, the Pixel may also report page views and registration. Declining does not affect access."],
          ],
        },
        bullets: [
          "Organizations that need a data processing agreement for their team's use of the hosted service can request one at privacy@aisa.one.",
        ],
      },
      {
        id: "retention",
        heading: "7. Data Retention & Deletion",
        bullets: [
          "Slack data & tokens: Encrypted Slack bot tokens are deleted immediately when an admin disconnects Slack in Chat apps or uninstalls the app from Slack. Requests to purge remaining Slack-sourced workspace data are completed within 14 business days.",
          "WhatsApp & Telegram bindings: Deleted immediately upon unlinking; WhatsApp thread state is automatically purged when unlinked or moved to another team.",
          "Workspace files & chat records: Retained while your team account is active so Waka can reference prior deliverables, with automated pruning of temporary sandbox artifacts.",
          "Full account or team deletion: You can immediately and permanently delete your own account from /account (after transferring or closing any multi-member teams where you are the sole admin and canceling any active subscription) or permanently delete a team you administer from /team. Self-service deletion immediately removes your OpenWaka database records, workspace files, AI memory, channel bindings, and triggers Slack uninstall and third-party connector revocation. If you cannot sign in, email privacy@aisa.one and we will complete removal within 14 business days for Slack workspace data and within 30 days for all other records (except records required for legal or billing compliance). Messages already delivered to Slack, WhatsApp, or Telegram servers cannot be deleted retroactively by OpenWaka.",
        ],
      },
      {
        id: "security",
        heading: "8. Security",
        paragraphs: [
          "We use TLS encryption in transit, encryption at rest for stored credentials and object storage, signed webhook verification for Slack, WhatsApp, and Telegram, short-lived hashed link codes, and per-team/per-member authorization checks before every model turn.",
        ],
      },
      {
        id: "legal-bases",
        heading: "9. Legal Bases for Processing (EEA, UK & Switzerland)",
        paragraphs: [
          "If you are in the European Economic Area, the United Kingdom, or Switzerland, we rely on the following legal bases:",
        ],
        bullets: [
          "Performance of a contract: creating and running your account and team, processing the messages, files, and tasks you send to Waka, delivering replies on the chat channels you link, and billing.",
          "Legitimate interests: keeping the service secure and reliable, preventing abuse and fraud, and understanding aggregate usage to improve Waka, balanced against your rights and freedoms.",
          "Consent: connecting third-party apps through OAuth and any optional processing we ask you to opt in to. You can withdraw consent at any time by disconnecting the app or contacting us; this does not affect processing that took place before.",
          "Legal obligations: keeping billing and tax records and responding to lawful requests.",
        ],
      },
      {
        id: "international-transfers",
        heading: "10. International Data Transfers",
        paragraphs: [
          "AIPay, Inc. is based in the United States (1111B South Governors Avenue, Dover, DE 19904, USA), and the providers listed in Section 6 process data in the United States and other countries. When personal data from the EEA, the UK, or Switzerland is transferred to a country without an adequacy decision, we rely on the EU-U.S. Data Privacy Framework and its UK and Swiss extensions where the recipient is certified, and otherwise on the European Commission's Standard Contractual Clauses, with the UK International Data Transfer Addendum and the Swiss amendments where they apply.",
          "You can request a copy of the relevant safeguards at privacy@aisa.one.",
        ],
      },
      {
        id: "rights",
        heading: "11. Your Privacy Rights (GDPR, CCPA & LGPD)",
        paragraphs: [
          "Depending on where you live (including the European Economic Area, the UK, Switzerland, California, and Brazil), you may have the right to access, correct, export, or delete your personal data, to restrict or object to certain processing, and to withdraw consent you have given. We do not sell personal information.",
          "To exercise any of these rights, use self-service deletion in /account or /team for immediate removal, or email privacy@aisa.one. We respond to privacy requests within 30 days and may ask you to verify your identity first. If a request concerns content in a team workspace, we may refer it to that team's administrator.",
          "You also have the right to lodge a complaint with a data protection authority, such as the supervisory authority in your EU or EEA country, the UK Information Commissioner's Office, the Swiss Federal Data Protection and Information Commissioner, or Brazil's ANPD.",
        ],
      },
      {
        id: "contact",
        heading: "12. Changes & Contact",
        paragraphs: [
          "We may update this Privacy Policy as Waka evolves and will revise the \"Last updated\" date at the top of this page when we do. For material changes, we will provide notice in the console or by email.",
          "AIPay, Inc. (dba AIsa) · Privacy: privacy@aisa.one · Support: developer@aisa.one · Website: https://openwaka.com",
        ],
      },
    ],
    relatedTitle: "Related pages",
    related: [
      { href: "/terms", label: "Terms of Service" },
      { href: "/support", label: "Help & Support" },
      { href: "/channels", label: "Open Chat apps" },
    ],
  },
  zh: {
    kicker: "法律与隐私",
    title: "隐私政策",
    subtitle:
      "说明 AIPay, Inc.（以 AIsa 名义运营）在你和团队使用 openwaka.com 托管版 Waka 及 Waka Slack 应用时，如何收集、使用、存储与删除数据。",
    updated: "最后更新：2026 年 12 月 19 日",
    tocTitle: "本页目录",
    sections: [
      {
        id: "scope",
        heading: "1. 适用范围",
        paragraphs: [
          "本隐私政策适用于由 AIPay, Inc.（简称「AIsa」或「我们」）在 openwaka.com 上运营的托管版 Waka 服务，包括网页控制台、Waka Slack 应用以及接入的 WhatsApp、Telegram 等聊天渠道。",
          "OpenWaka 也支持自托管部署。如果你使用的是团队自行部署的实例，由该部署的管理员而非 AIPay, Inc. 负责控制和保护你的数据。",
        ],
      },
      {
        id: "information-we-collect",
        heading: "2. 我们收集的信息",
        bullets: [
          "账号与团队信息：邮箱地址、显示名称、界面语言与时区偏好、团队成员关系与角色（所有者、管理员、成员）。",
          "对话、文件与产物：你发给 Waka 的消息、上传的附件或语音、Waka 生成的文档/表格/PDF、定时任务配置，以及你要求记住的团队/个人记忆。",
          "已连接的第三方集成与计费：你在控制台主动授权连接的工具状态，以及开启计费时通过 Stripe 处理的订阅与额度记录。",
          "运行与安全日志：用于保障服务稳定、校验 webhook 签名和防止滥用的请求时间、错误诊断与用量记录。",
        ],
      },
      {
        id: "slack-data-practices",
        heading: "3. Slack 应用数据处理说明",
        paragraphs: [
          "当 Slack 工作区管理员通过 OAuth 安装 Waka 应用时，Waka 会获得该工作区的 bot token，并仅处理响应团队提问所需的 Slack 事件。",
          "每一条来自 Slack 的 webhook 请求都会使用 Slack v0 HMAC 签名校验（含 5 分钟防重放窗口）；签名无效或未匹配到有效安装记录的请求会被直接丢弃。",
          "我们仅申请以下最小化 Slack 权限（bot scopes）：",
        ],
        table: {
          headers: ["Slack 权限范围", "具体用途"],
          rows: [
            ["app_mentions:read, chat:write, assistant:write", "接收频道里的 @Waka 提及、展示执行进度，并把回复或确认按钮发回原话题或私聊。"],
            ["channels:history, groups:history, im:history, mpim:history", "读取成员私聊或 @Waka 的当前话题/私聊上下文。在频道中，Waka 还可以读取同一频道的近期消息和更早的话题：当成员在新消息中 @Waka 时，或当请求需要参考更早的讨论时。"],
            ["channels:read, groups:read, im:read, mpim:read", "读取会话信息，判断谁可以看到回复，以及 Waka 可以在该会话中使用哪些记忆。"],
            ["files:read, files:write", "读取你在提问中附带的文件，并将你要求生成的表格、PDF 或文档上传回该话题。"],
            ["reactions:write", "当有成员加入 Waka 所在的 Slack 频道时，给加入提示消息添加挥手表情回应。"],
            ["users:read, users:read.email", "识别发送者身份、拦截机器人或已删账号，并通过已验证邮箱匹配 OpenWaka 团队成员。"],
          ],
        },
        bullets: [
          "Token 加密存储：每个工作区的 Slack bot token 在写入 PostgreSQL 数据库前都会加密。",
          "严格团队隔离：Slack 工作区数据、文件与会话按团队隔离，绝不跨团队共享。",
          "不用于模型训练：我们不出售 Slack 数据，也不使用你的 Slack 消息或文件训练基础大模型。",
          "断开与卸载清理：在控制台「聊天应用」点击 Disconnect 会立即删除 OpenWaka 本地保存的加密 bot token 并尝试从 Slack 卸载应用；收到 Slack 卸载（app_uninstalled）或吊销（tokens_revoked）事件时同样立即删除本地 token 并断开连接。如需在卸载后一并清除 Slack 自动创建的成员记录或历史数据，发信至 privacy@aisa.one，我们会在 14 个工作日内完成清理。",
        ],
      },
      {
        id: "other-channels",
        heading: "4. WhatsApp、Telegram 与网页聊天",
        bullets: [
          "网页聊天：每位已登录成员在各自团队内拥有独立私聊，通过控制台登录会话鉴权。",
          "Telegram：仅支持一对一私聊，通过 10 分钟有效的一次性哈希 /start 绑定码关联；解绑后立即移除关联并结束会话。",
          "WhatsApp：通过 Meta 官方 WhatsApp Business Cloud API 提供一对一私聊；解绑或切换团队时自动清除 WhatsApp 线程历史。依据 Meta 的 AI 服务商条款，WhatsApp AI 对话面向欧盟、欧洲经济区、巴西和土耳其号码开放，定时结果遵循 WhatsApp 24 小时消息窗口规则。",
        ],
      },
      {
        id: "how-we-use",
        heading: "5. 信息使用方式",
        bullets: [
          "提供并维护 Waka 网页控制台、各聊天渠道、定时任务与已授权的工具执行。",
          "完成身份校验与权限控制，并在发邮件或已连接工具中的破坏性操作等高影响动作前请求人工确认。",
          "在开启计费时计量额度并处理订阅账单。",
          "排查故障、防范滥用，并响应你的支持与合规请求。",
        ],
      },
      {
        id: "subprocessors",
        heading: "6. 基础设施与子处理方",
        paragraphs: [
          "我们也按团队统计产品使用情况，了解设置在哪里失败、结果是否送达。这些事件可能包含团队和账号标识、登录和邀请步骤、功能使用、连接和审批结果、文件类别、任务和投递状态、耗时、用量限制及结账步骤。这些产品事件不含消息正文、文件名、搜索词或凭据。产品分析可以独立于 Agent 追踪运行。",
          "我们与受保密和数据保护条款约束的服务商协作，运行托管服务并衡量使用情况。openwaka.com 会以标准 OpenTelemetry 格式向 PostHog 发送 Agent 运行追踪：内部用户、团队与会话 ID，渠道、模型、token 用量、耗时、状态码，以及网页搜索的查询词、来源链接和简短摘录。不包含对话消息、文件及其他工具的输入输出，链接中的令牌和凭证会在导出前去除："],
        table: {
          headers: ["服务商", "职责"],
          rows: [
            ["Vercel", "应用托管、无服务器运行与边缘分发。"],
            ["Neon / PostgreSQL", "主关系数据库，存储团队数据、渠道状态与加密凭证。"],
            ["Amazon Web Services (S3)", "工作区文件、产物与记忆笔记的加密私有存储。"],
            ["Resend", "发送登录验证码与团队邀请邮件。"],
            ["Stripe", "开启计费后的订阅与支付处理。"],
            ["Dub", "通过合作伙伴链接访问时，网站会用第一方 Cookie 记录这次点击，最长保留 90 天。Dub 会根据推荐信息、账号 ID、注册时间、创建团队和 Stripe 支付记录确认佣金归属。"],
            ["AI 模型提供商与 AIsa API", "响应单轮对话所需的模型推理与商业数据查询。"],
            ["OOMOL Connector", "仅在成员主动连接第三方应用时托管其 OAuth 授权。"],
            ["聊天平台（Meta WhatsApp Business Cloud API、Telegram、Slack）", "在你的团队接入的聊天渠道上收发消息。各平台也会按其自身条款和隐私政策处理这些数据。"],
            ["PostHog", "接收 Agent 运行追踪和产品分析数据，包括账号 ID、邮箱、注册方式和支付信息（账单号、金额、币种和类型）。"],
            ["通过 PostHog 对接 Google Ads 或 Meta Ads", "经你允许后，我们用第一方 Cookie 保存广告点击 ID 和到访时间。在到访后的 90 天内，我们可以将你的注册、开通订阅和手动充值关联到这次点击，并向提示中指明的平台回传转化。对于 Meta 广告，Meta Pixel 还可能记录页面浏览和注册。拒绝不影响使用。"],
          ],
        },
        bullets: ["组织如需为团队使用托管服务签署数据处理协议（DPA），可发信至 privacy@aisa.one 申请。"],
      },
      {
        id: "retention",
        heading: "7. 数据保留与删除",
        bullets: [
          "Slack 数据与 token：在控制台断开连接或从 Slack 卸载应用时立即删除本地加密 token；关于清除其余 Slack 来源工作区数据的请求在 14 个工作日内完成。",
          "WhatsApp / Telegram 绑定：解绑时立即删除，WhatsApp 线程状态同步清除。",
          "工作区文件与对话：在团队账号有效期内保留以便持续协作，临时沙箱产物会定期自动清理。",
          "整账号或团队删除：你可直接在控制台「个人资料」（/account）自助立即永久删除个人账号（多人团队唯一管理员需先转交或删除团队，有活跃订阅需先取消），团队管理员也可在「团队设置」（/team）自助永久删除整个团队，系统会立即清除 OpenWaka 数据库记录、工作区文件、AI 记忆与渠道绑定并触发 Slack 卸载与第三方连接器吊销。若无法登录控制台，也可发信至 privacy@aisa.one，我们会在 14 个工作日内完成 Slack 工作区数据清理、30 天内完成其余记录清理（法律法规或账单合规要求保留的除外）。已发往 Slack、WhatsApp、Telegram 外部服务器的历史消息无法由 OpenWaka 反向删除。",
        ],
      },
      {
        id: "security",
        heading: "8. 安全措施",
        paragraphs: [
          "全站传输采用 TLS 加密，凭证与对象存储静态加密；Slack、WhatsApp 和 Telegram webhook 均做签名校验；绑定码单次有效且仅存哈希；每轮模型调用前均校验当前团队成员权限。",
        ],
      },
      {
        id: "legal-bases",
        heading: "9. 处理的法律依据（欧洲经济区、英国与瑞士）",
        paragraphs: ["如果你位于欧洲经济区、英国或瑞士，我们基于以下法律依据处理你的个人数据："],
        bullets: [
          "履行合同：创建和运行你的账号与团队，处理你发给 Waka 的消息、文件和任务，在你接入的聊天渠道上回复，以及计费。",
          "正当利益：保障服务安全稳定、防范滥用与欺诈、通过汇总用量改进 Waka，并与你的权利和自由相权衡。",
          "同意：通过 OAuth 连接第三方应用，以及我们请你主动开启的其他可选处理。你可随时断开该应用或联系我们撤回同意，撤回不影响此前已进行的处理。",
          "法定义务：保存账单与税务记录，响应合法的调取要求。",
        ],
      },
      {
        id: "international-transfers",
        heading: "10. 跨境数据传输",
        paragraphs: [
          "AIPay, Inc. 位于美国（1111B South Governors Avenue, Dover, DE 19904, USA），第 6 节所列服务商会在美国及其他国家处理数据。来自欧洲经济区、英国或瑞士的个人数据传输到未获充分性认定的国家时，若接收方已加入欧盟—美国数据隐私框架（含英国、瑞士扩展），我们依据该框架传输；否则采用欧盟委员会标准合同条款（SCC），并在适用时附加英国国际数据传输附录和瑞士修订条款。",
          "如需相关保障措施的副本，可发信至 privacy@aisa.one 索取。",
        ],
      },
      {
        id: "rights",
        heading: "11. 你的隐私权利（GDPR / CCPA / LGPD）",
        paragraphs: [
          "依据你所在地区的法律（包括欧洲经济区、英国、瑞士、美国加州与巴西），你有权查询、更正、导出或删除个人数据，限制或反对特定处理，并撤回已给出的同意。我们不出售个人数据。",
          "如需行使上述权利，可在控制台 /account 或 /team 直接自助立即删除，或发送邮件至 privacy@aisa.one，我们会在 30 天内回复处理，处理前可能需要核实你的身份。如请求涉及团队工作区内的内容，我们可能会转交该团队管理员处理。",
          "你也有权向数据保护机构投诉，例如你所在欧盟或欧洲经济区国家的监管机构、英国信息专员办公室（ICO）、瑞士联邦数据保护和信息专员（FDPIC）或巴西国家数据保护局（ANPD）。",
        ],
      },
      {
        id: "contact",
        heading: "12. 变更与联系我们",
        paragraphs: [
          "随着产品迭代我们可能更新本政策，并同步更新页面顶部的「最后更新」日期；若有重大变更，我们会在控制台或通过邮件告知。",
          "AIPay, Inc.（dba AIsa） · 隐私：privacy@aisa.one · 支持：developer@aisa.one · 网站：https://openwaka.com",
        ],
      },
    ],
    relatedTitle: "相关页面",
    related: [
      { href: "/terms", label: "服务条款" },
      { href: "/support", label: "帮助与支持" },
      { href: "/channels", label: "打开聊天应用" },
    ],
  },
  "pt-BR": {
    kicker: "Legal",
    title: "Política de Privacidade",
    subtitle:
      "Como a AIPay, Inc. (operando como AIsa) coleta, usa, armazena e exclui dados quando sua equipe usa o serviço hospedado da Waka em openwaka.com e o app Waka para Slack.",
    updated: "Última atualização: 19 de dezembro de 2026",
    tocTitle: "Nesta página",
    sections: [
      {
        id: "scope",
        heading: "1. Visão geral e escopo",
        paragraphs: [
          "Esta Política de Privacidade aplica-se ao serviço hospedado da Waka operado pela AIPay, Inc. (\"AIsa\", \"nós\") em openwaka.com, incluindo o console web, o app Waka para Slack e os canais WhatsApp e Telegram.",
          "A OpenWaka também pode ser auto-hospedada. Em implantações próprias, o administrador da sua organização — e não a AIPay, Inc. — controla os dados do workspace sob sua própria política.",
        ],
      },
      {
        id: "information-we-collect",
        heading: "2. Informações que coletamos",
        bullets: [
          "Conta e equipe: e-mail, nome de exibição, idioma, fuso horário, associações de equipe e função (proprietário, admin ou membro).",
          "Mensagens, arquivos e entregas: solicitações enviadas à Waka, arquivos ou áudios anexados, planilhas/PDFs/documentos gerados, tarefas agendadas e notas de memória salvas a seu pedido.",
          "Integrações e cobrança: estado das conexões OAuth que você autorizar no console e registros de assinatura/créditos via Stripe quando a cobrança estiver ativa.",
          "Logs operacionais e de segurança: registros de verificação de webhooks, diagnóstico de erros e métricas necessárias para manter o serviço confiável e seguro.",
        ],
      },
      {
        id: "slack-data-practices",
        heading: "3. Práticas de dados do app para Slack",
        paragraphs: [
          "Quando um administrador instala o app Waka via OAuth, a Waka recebe um bot token restrito àquele workspace e processa apenas os eventos necessários para responder à sua equipe.",
          "Todas as requisições de webhook do Slack passam por verificação de assinatura HMAC v0 com janela de cinco minutos. Requisições sem assinatura válida ou instalação ativa são descartadas.",
          "Solicitamos apenas os escopos de bot listados abaixo:",
        ],
        table: {
          headers: ["Escopo de bot do Slack", "Finalidade"],
          rows: [
            ["app_mentions:read, chat:write, assistant:write", "Receber menções @Waka, mostrar andamento e enviar respostas ou botões de confirmação no tópico ou DM."],
            ["channels:history, groups:history, im:history, mpim:history", "Ler o tópico ou a DM em que o membro conversa ou menciona a Waka. Nos canais, a Waka também pode ler mensagens recentes e tópicos anteriores desse mesmo canal: quando um membro a menciona em uma nova mensagem ou quando um pedido precisa de uma discussão anterior."],
            ["channels:read, groups:read, im:read, mpim:read", "Consultar os dados da conversa para identificar quem pode ver a resposta e quais memórias a Waka pode usar ali."],
            ["files:read, files:write", "Ler arquivos enviados ao pedir ajuda à Waka e anexar entregas solicitadas (planilhas, PDFs, documentos) de volta ao tópico."],
            ["reactions:write", "Adicionar uma reação de aceno quando um membro entra em um canal do Slack em que a Waka está."],
            ["users:read, users:read.email", "Identificar o remetente, bloquear bots/contas externas ou excluídas e associar e-mails verificados à equipe na OpenWaka."],
          ],
        },
        bullets: [
          "Armazenamento criptografado: o bot token do Slack é criptografado em repouso no banco PostgreSQL.",
          "Isolamento por equipe: dados, arquivos e sessões do Slack ficam restritos à equipe conectada e nunca são compartilhados com outras equipes.",
          "Sem treino de modelos: não vendemos dados do Slack nem usamos suas mensagens ou arquivos para treinar modelos de IA fundamentais.",
          "Desconexão e desinstalação: clicar em Disconnect em Apps de mensagem exclui imediatamente o bot token criptografado armazenado pela OpenWaka e tenta desinstalar o app no Slack; eventos de desinstalação (app_uninstalled) ou revogação (tokens_revoked) também excluem o token imediatamente. Para remover membros criados via Slack ou histórico restante após desinstalar, escreva para privacy@aisa.one e concluímos a exclusão em até 14 dias úteis.",
        ],
      },
      {
        id: "other-channels",
        heading: "4. WhatsApp, Telegram e chat na web",
        bullets: [
          "Chat na web: conversas privadas 1:1 por membro autenticado em cada equipe.",
          "Telegram: apenas chats privados 1:1 vinculados por código /start único com hash válido por 10 minutos; desvincular encerra o vínculo e a sessão imediatamente.",
          "WhatsApp: chats privados 1:1 pela API Cloud do WhatsApp Business (Meta), vinculados por código único. Desvincular ou mudar de equipe apaga o histórico salvo do WhatsApp. Seguindo as regras da Meta para provedores de IA, o chat de IA no WhatsApp atende números da UE, EEE, Brasil e Turquia, e envios agendados respeitam a janela de 24 horas do WhatsApp.",
        ],
      },
      {
        id: "how-we-use",
        heading: "5. Como usamos as informações",
        bullets: [
          "Operar e manter o console web, os apps de mensagem, as tarefas agendadas e as ferramentas conectadas.",
          "Autenticar usuários, aplicar permissões de equipe e exigir confirmação humana explícita antes de ações externas de alto impacto ou destrutivas (como enviar e-mails ou alterações destrutivas em ferramentas conectadas).",
          "Medir créditos e processar assinaturas quando a cobrança estiver ativada.",
          "Garantir confiabilidade, prevenir abuso e responder a solicitações de suporte ou legais.",
        ],
      },
      {
        id: "subprocessors",
        heading: "6. Provedores e subprocessadores",
        paragraphs: [
          "Também medimos o uso do produto por equipe para entender onde a configuração falha e se os resultados chegam às pessoas. Esses eventos podem incluir IDs de equipe e conta, etapas de login e convite, uso de recursos, resultados de conexões e aprovações, categorias de arquivos, estado de tarefas e entregas, duração, limites de uso e etapas de pagamento. Esses eventos de produto não incluem o texto das mensagens, nomes de arquivos, termos de busca nem credenciais. A análise do produto pode funcionar independentemente dos rastros do agente.",
          "Trabalhamos com provedores sujeitos a obrigações contratuais de confidencialidade e proteção de dados para operar o serviço hospedado e medir seu uso. O openwaka.com envia rastros de execução do agente ao PostHog no formato padrão OpenTelemetry: IDs internos de usuário, equipe e conversa, canal, modelo, uso de tokens, tempos, códigos de status e as consultas de busca na web com links de origem e trechos curtos. Mensagens da conversa, arquivos e entradas e saídas de outras ferramentas não são incluídos, e tokens e credenciais são removidos dos links antes do envio:"],
        table: {
          headers: ["Provedor", "Função"],
          rows: [
            ["Vercel", "Hospedagem da aplicação, runtime serverless e entrega em borda."],
            ["Neon / PostgreSQL", "Banco de dados relacional para contas, estado dos canais e credenciais criptografadas."],
            ["Amazon Web Services (S3)", "Armazenamento privado criptografado de arquivos, entregas e notas de memória."],
            ["Resend", "Envio de códigos de login e convites de equipe por e-mail."],
            ["Stripe", "Cobrança de assinaturas e pagamentos (quando ativado)."],
            ["Dub", "Ao acessar um link de parceiro, um cookie próprio registra o clique por até 90 dias. A Dub usa os dados da indicação, o ID da sua conta, a data de cadastro, a criação da equipe e os pagamentos da Stripe para atribuir comissões."],
            ["Provedores de IA e API AIsa", "Inferência de modelos e consultas de dados comerciais solicitadas na conversa."],
            ["OOMOL Connector", "Gestão de tokens OAuth apenas para integrações que o membro conectar explicitamente."],
            ["Plataformas de mensagens (API Cloud do WhatsApp Business da Meta, Telegram, Slack)", "Entregam as mensagens nos canais de chat que sua equipe vincular. Cada plataforma também trata esses dados conforme seus próprios termos e política de privacidade."],
            ["PostHog", "Rastros de execução do agente e análise de uso, incluindo ID da conta, e-mail, método de cadastro e dados de pagamento (ID da fatura, valor, moeda e tipo)."],
            ["Google Ads ou Meta Ads via PostHog", "Com sua permissão, um cookie próprio salva o ID do clique no anúncio e o horário da visita. Por até 90 dias, podemos associar seu cadastro, nova assinatura e recargas manuais ao anúncio e enviar essas conversões à plataforma indicada no aviso. No caso da Meta, o Pixel também pode registrar visualizações e cadastro. Recusar não afeta seu acesso."],
          ],
        },
        bullets: [
          "Organizações que precisarem de um acordo de processamento de dados (DPA) para o uso do serviço hospedado pela equipe podem solicitá-lo em privacy@aisa.one.",
        ],
      },
      {
        id: "retention",
        heading: "7. Retenção e exclusão de dados",
        bullets: [
          "Dados e tokens do Slack: o bot token criptografado é excluído imediatamente ao desconectar no console ou desinstalar no Slack; solicitações de exclusão de dados restantes originados do Slack são concluídas em até 14 dias úteis.",
          "Vínculos de WhatsApp e Telegram: excluídos imediatamente ao desvincular; o histórico de tópicos do WhatsApp é limpo automaticamente.",
          "Arquivos e conversas: mantidos enquanto a conta da equipe estiver ativa, com limpeza automática de artefatos temporários de sandbox.",
          "Exclusão completa de conta ou equipe: você pode excluir imediatamente e de forma permanente sua conta em /account (após transferir ou encerrar equipes com outros membros onde seja o único administrador e cancelar assinaturas ativas) ou excluir uma equipe que administra em /team. A exclusão pelo console apaga imediatamente registros do OpenWaka, arquivos do workspace, memória de IA, vínculos de canais e aciona a desinstalação do Slack e revogação de conectores. Se não puder entrar na conta, envie um e-mail para privacy@aisa.one e concluiremos em até 14 dias úteis para dados de workspaces do Slack e em até 30 dias para demais registros (salvo retenções legais ou fiscais). Mensagens já entregues aos servidores do Slack, WhatsApp ou Telegram não podem ser apagadas retroativamente pelo OpenWaka.",
        ],
      },
      {
        id: "security",
        heading: "8. Segurança",
        paragraphs: [
          "Usamos criptografia TLS em trânsito, criptografia em repouso para credenciais e armazenamento de objetos, validação de assinatura em webhooks do Slack, WhatsApp e Telegram, códigos de vínculo com hash e verificação de permissão em cada turno.",
        ],
      },
      {
        id: "legal-bases",
        heading: "9. Bases legais do tratamento (EEE, Reino Unido e Suíça)",
        paragraphs: ["Se você estiver no Espaço Econômico Europeu, no Reino Unido ou na Suíça, tratamos seus dados pessoais com base em:"],
        bullets: [
          "Execução de contrato: criar e manter sua conta e equipe, processar as mensagens, arquivos e tarefas que você envia à Waka, responder nos canais de chat que você vincular e cobrar.",
          "Legítimo interesse: manter o serviço seguro e confiável, prevenir abuso e fraude e entender o uso agregado para melhorar a Waka, sempre ponderado com seus direitos e liberdades.",
          "Consentimento: conectar apps de terceiros via OAuth e qualquer tratamento opcional que pedirmos que você ative. Você pode retirar o consentimento a qualquer momento desconectando o app ou falando conosco, sem afetar o tratamento feito antes.",
          "Obrigação legal: manter registros fiscais e de cobrança e atender a solicitações legais.",
        ],
      },
      {
        id: "international-transfers",
        heading: "10. Transferências internacionais de dados",
        paragraphs: [
          "A AIPay, Inc. está sediada nos Estados Unidos (1111B South Governors Avenue, Dover, DE 19904, USA), e os provedores listados na Seção 6 tratam dados nos Estados Unidos e em outros países. Quando dados pessoais do EEE, do Reino Unido ou da Suíça são transferidos para um país sem decisão de adequação, usamos o EU-U.S. Data Privacy Framework e suas extensões para o Reino Unido e a Suíça quando o destinatário é certificado e, nos demais casos, as Cláusulas Contratuais Padrão da Comissão Europeia, com o Adendo de Transferência Internacional do Reino Unido e os ajustes suíços quando aplicáveis.",
          "Você pode solicitar uma cópia das salvaguardas aplicáveis em privacy@aisa.one.",
        ],
      },
      {
        id: "rights",
        heading: "11. Seus direitos de privacidade (LGPD, GDPR e CCPA)",
        paragraphs: [
          "Conforme a legislação aplicável (incluindo LGPD no Brasil, GDPR na UE e no EEE, as leis do Reino Unido e da Suíça e CCPA na Califórnia), você pode solicitar acesso, correção, portabilidade ou exclusão de seus dados pessoais, limitar ou se opor a determinados tratamentos e retirar um consentimento dado. Não vendemos informações pessoais.",
          "Para exercer seus direitos, use a exclusão imediata no console em /account ou /team, ou escreva para privacy@aisa.one. Respondemos em até 30 dias e podemos pedir que você confirme sua identidade antes. Se o pedido envolver conteúdo do workspace de uma equipe, podemos encaminhá-lo ao administrador dessa equipe.",
          "Você também pode apresentar reclamação a uma autoridade de proteção de dados, como a ANPD no Brasil, a autoridade de controle do seu país na UE ou no EEE, o ICO no Reino Unido ou o FDPIC na Suíça.",
        ],
      },
      {
        id: "contact",
        heading: "12. Alterações e contato",
        paragraphs: [
          "Podemos atualizar esta política conforme o produto evolui, atualizando a data no topo da página e avisando sobre mudanças relevantes.",
          "AIPay, Inc. (dba AIsa) · Privacidade: privacy@aisa.one · Suporte: developer@aisa.one · Site: https://openwaka.com",
        ],
      },
    ],
    relatedTitle: "Páginas relacionadas",
    related: [
      { href: "/terms", label: "Termos de Serviço" },
      { href: "/support", label: "Ajuda e Suporte" },
      { href: "/channels", label: "Abrir Apps de mensagem" },
    ],
  },
};

/** German uses the English original unchanged: legal text is not machine-translated (needs review by counsel). */
const PRIVACY: Record<Locale, InfoDocument> = { ...PRIVACY_TRANSLATED, de: PRIVACY_TRANSLATED.en };

const TERMS_TRANSLATED: Record<Exclude<Locale, "de">, InfoDocument> = {
  en: {
    kicker: "Legal",
    title: "Terms of Service",
    subtitle:
      "Terms governing access to and use of the hosted Waka service at openwaka.com operated by AIPay, Inc. (dba AIsa).",
    updated: "Last updated: December 4, 2026",
    tocTitle: "On this page",
    sections: [
      {
        id: "acceptance",
        heading: "1. Acceptance & Scope",
        paragraphs: [
          "These Terms of Service (\"Terms\") form an agreement between AIPay, Inc. (dba \"AIsa\", \"we\", \"us\") and you or the organization you represent (\"you\") governing your use of the hosted Waka service at openwaka.com, including the web console and the Waka Slack App.",
          "These Terms supplement the AIsa Services Agreement (available at https://aisa.one/legal/terms-of-service). If you self-host the open-source OpenWaka software on your own infrastructure, your use of the source code is governed by the repository license rather than these hosted service terms.",
        ],
      },
      {
        id: "accounts",
        heading: "2. Accounts & Team Administration",
        bullets: [
          "You must provide an accurate, verified email address and keep your sign-in credentials secure.",
          "If you create a team or connect a workspace channel (such as Slack), you represent that you have the authority to bind your organization and authorize Waka to access that workspace.",
          "Team administrators are responsible for managing member invitations, roles, connected chat apps, and third-party integrations for their team.",
        ],
      },
      {
        id: "chat-apps",
        heading: "3. Chat Apps & Third-Party Connectors",
        paragraphs: [
          "Waka integrates with third-party messaging platforms (Slack, WhatsApp, Telegram) and external tools you choose to connect. Your use of those third-party services remains subject to their respective terms and policies.",
          "An administrator may disconnect Slack at any time from Chat apps (which immediately removes OpenWaka's stored bot token and attempts to uninstall the app from Slack) or directly from Slack workspace app settings to confirm removal and revoke workspace access.",
        ],
      },
      {
        id: "customer-data",
        heading: "4. Your Data & Outputs",
        bullets: [
          "You retain all rights to the messages, files, and business data you submit to Waka, as well as the reports, spreadsheets, and deliverables generated for your team.",
          "You grant us only the limited license necessary to host, process, and transmit your data to deliver the Waka service and fulfill your team's requests.",
          "We do not use your workspace content or Slack messages to train foundation AI models.",
        ],
      },
      {
        id: "acceptable-use",
        heading: "5. Acceptable Use",
        bullets: [
          "Do not use Waka to violate laws, infringe third-party rights, distribute malware or spam, or bypass security and rate-limit controls.",
          "Do not submit payment card numbers, government IDs, or regulated health records unless explicitly authorized in a separate written agreement.",
          "Review AI-generated outputs and external action confirmations before approving outward messages, emails, or changes to production systems.",
        ],
      },
      {
        id: "billing",
        heading: "6. Credits & Billing",
        paragraphs: [
          "Where paid plans or usage credits apply, fees are displayed in the console and processed via Stripe. Credits are consumed by model turns and paid data tools executed on your team's behalf. You can manage or cancel subscriptions in Billing at any time.",
        ],
      },
      {
        id: "disclaimers",
        heading: "7. Disclaimers & Limitation of Liability",
        paragraphs: [
          "The hosted Waka service is provided \"as is\" and \"as available.\" AI outputs may occasionally contain inaccuracies; you remain responsible for verifying important business, financial, or legal decisions.",
          "To the maximum extent permitted by law, AIPay, Inc. will not be liable for indirect, incidental, special, consequential, or lost-profit damages, and our total aggregate liability under these Terms will not exceed the fees you paid to us for the hosted Waka service in the twelve months preceding the claim (or USD $100 if you used the service free of charge).",
        ],
      },
      {
        id: "termination",
        heading: "8. Suspension & Termination",
        paragraphs: [
          "You may stop using Waka and disconnect your chat apps at any time. We may suspend or terminate access if required by law, to protect the service from abuse, or for material breach of these Terms. Data deletion requests are handled per our Privacy Policy.",
        ],
      },
      {
        id: "contact",
        heading: "9. Changes & Contact",
        paragraphs: [
          "We may update these Terms from time to time by posting a revised version on this page with an updated date. Continued use after changes take effect constitutes acceptance.",
          "AIPay, Inc. (dba AIsa) · Email: developer@aisa.one · Website: https://openwaka.com",
        ],
      },
    ],
    relatedTitle: "Related pages",
    related: [
      { href: "/privacy", label: "Privacy Policy" },
      { href: "/support", label: "Help & Support" },
      { href: "/channels", label: "Open Chat apps" },
    ],
  },
  zh: {
    kicker: "法律条款",
    title: "服务条款",
    subtitle: "规范你和团队使用由 AIPay, Inc.（AIsa）在 openwaka.com 上运营的托管版 Waka 服务。",
    updated: "最后更新：2026 年 12 月 4 日",
    tocTitle: "本页目录",
    sections: [
      {
        id: "acceptance",
        heading: "1. 接受与适用范围",
        paragraphs: [
          "本服务条款（下称「本条款」）构成你或你所代表的组织与 AIPay, Inc.（以「AIsa」名义运营）之间关于使用 openwaka.com 托管版 Waka 服务（含网页控制台与 Waka Slack 应用）的协议。",
          "本条款补充《AIsa 服务协议》（https://aisa.one/legal/terms-of-service）。如果你自行托管开源版 OpenWaka，源代码的使用受仓库开源协议约束，不适用本托管服务条款。",
        ],
      },
      {
        id: "accounts",
        heading: "2. 账号与团队管理",
        bullets: [
          "你需使用真实、已验证的邮箱并妥善保管登录凭证。",
          "当你创建团队或接入 Slack 等工作区渠道时，你确认自己有权代表所属组织授权 Waka 访问该工作区。",
          "团队管理员负责管理成员邀请、权限角色、已连接的聊天应用以及第三方工具授权。",
        ],
      },
      {
        id: "chat-apps",
        heading: "3. 聊天应用与第三方集成",
        paragraphs: [
          "Waka 可连接 Slack、WhatsApp、Telegram 及你主动授权的第三方工具；你对这些第三方平台的使用同时受其各自条款约束。",
          "管理员可随时在控制台「聊天应用」点击 Disconnect（立即删除 OpenWaka 保存的 bot token 并尝试从 Slack 卸载），或直接在 Slack 工作区应用设置中确认卸载并收回访问权限。",
        ],
      },
      {
        id: "customer-data",
        heading: "4. 数据权属与产出",
        bullets: [
          "你保留对自己提交给 Waka 的消息、文件和业务数据，以及 Waka 为你生成的报告、表格和产物的全部权利。",
          "你仅授予我们为托管、处理和传输数据以交付服务所必需的有限许可。",
          "我们不会使用你的工作区内容或 Slack 消息来训练基础大模型。",
        ],
      },
      {
        id: "acceptable-use",
        heading: "5. 合规使用规范",
        bullets: [
          "不得利用 Waka 违法违规、侵犯第三方权益、发送垃圾信息或恶意代码，或绕过安全与限流控制。",
          "未经另行书面协议明确授权，请勿提交银行卡敏感数据、政府证件号或受监管的医疗隐私记录。",
          "在批准 Waka 对外发邮件或改动外部业务系统前，请核对 AI 生成的内容与确认卡片。",
        ],
      },
      {
        id: "billing",
        heading: "6. 额度与计费",
        paragraphs: [
          "涉及付费套餐或用量额度时，费用在控制台清晰展示并由 Stripe 结算。额度按实际对话轮次和付费数据工具消耗；你可随时在账单页面管理或取消订阅。",
        ],
      },
      {
        id: "disclaimers",
        heading: "7. 免责声明与责任限制",
        paragraphs: [
          "托管版 Waka 按「现状」及「可用」基础提供。AI 输出可能偶有偏差，重要商业、财务或法律决策仍需由你复核确认。",
          "在法律允许的最大范围内，AIPay, Inc. 不对间接、附带、特殊或利润损失承担责任；我们在本条款下的累计赔偿上限不超过你在索赔前十二个月内为托管版 Waka 实际支付的费用（免费使用情形下不超过 100 美元）。",
        ],
      },
      {
        id: "termination",
        heading: "8. 暂停与终止",
        paragraphs: [
          "你可随时停止使用并断开聊天应用。若因法律要求、防范滥用或严重违反本条款，我们可能暂停或终止访问。数据删除按《隐私政策》执行。",
        ],
      },
      {
        id: "contact",
        heading: "9. 条款变更与联系方式",
        paragraphs: [
          "我们可能适时更新本条款并在页面顶部更新日期；变更生效后继续使用即视为同意。",
          "AIPay, Inc.（dba AIsa） · 邮箱：developer@aisa.one · 网站：https://openwaka.com",
        ],
      },
    ],
    relatedTitle: "相关页面",
    related: [
      { href: "/privacy", label: "隐私政策" },
      { href: "/support", label: "帮助与支持" },
      { href: "/channels", label: "打开聊天应用" },
    ],
  },
  "pt-BR": {
    kicker: "Legal",
    title: "Termos de Serviço",
    subtitle:
      "Termos que regem o acesso e uso do serviço hospedado da Waka em openwaka.com, operado pela AIPay, Inc. (AIsa).",
    updated: "Última atualização: 4 de dezembro de 2026",
    tocTitle: "Nesta página",
    sections: [
      {
        id: "acceptance",
        heading: "1. Aceitação e escopo",
        paragraphs: [
          "Estes Termos de Serviço (\"Termos\") constituem um acordo entre a AIPay, Inc. (\"AIsa\", \"nós\") e você ou a organização que você representa (\"você\") para uso do serviço hospedado da Waka em openwaka.com, incluindo o console web e o app Waka para Slack.",
          "Estes Termos complementam o AIsa Services Agreement (https://aisa.one/legal/terms-of-service). Caso você auto-hospede o código aberto da OpenWaka em sua própria infraestrutura, aplica-se a licença do repositório.",
        ],
      },
      {
        id: "accounts",
        heading: "2. Contas e administração de equipe",
        bullets: [
          "Forneça um e-mail válido e verificado e mantenha seu acesso protegido.",
          "Ao criar uma equipe ou conectar um canal de workspace (como o Slack), você declara ter autorização para vincular sua organização e aprovar o acesso da Waka.",
          "Administradores são responsáveis por convites, permissões, apps de mensagem conectados e integrações de terceiros da equipe.",
        ],
      },
      {
        id: "chat-apps",
        heading: "3. Apps de mensagem e integrações",
        paragraphs: [
          "A Waka conecta-se a plataformas de terceiros (Slack, WhatsApp, Telegram) e ferramentas externas autorizadas por você, sujeitas aos termos de cada provedor.",
          "Um administrador pode desconectar o Slack a qualquer momento em Apps de mensagem (removendo imediatamente o bot token salvo pela OpenWaka e tentando desinstalar o app no Slack) ou diretamente nas configurações de apps do Slack para confirmar a remoção e revogar o acesso.",
        ],
      },
      {
        id: "customer-data",
        heading: "4. Seus dados e entregas",
        bullets: [
          "Você mantém a titularidade sobre mensagens, arquivos e dados enviados à Waka, bem como sobre relatórios, planilhas e entregas geradas para sua equipe.",
          "Você nos concede apenas a licença limitada necessária para hospedar, processar e entregar o serviço.",
          "Não usamos o conteúdo do seu workspace nem mensagens do Slack para treinar modelos fundamentais de IA.",
        ],
      },
      {
        id: "acceptable-use",
        heading: "5. Uso aceitável",
        bullets: [
          "Não utilize a Waka para atividades ilegais, violação de direitos de terceiros, envio de spam/malware ou tentativa de burlar limites e controles de segurança.",
          "Não envie dados de cartão de pagamento, documentos governamentais sensíveis ou prontuários médicos regulados sem acordo escrito específico.",
          "Revise as respostas geradas por IA e cartões de confirmação antes de aprovar envios externos ou alterações em sistemas.",
        ],
      },
      {
        id: "billing",
        heading: "6. Créditos e cobrança",
        paragraphs: [
          "Quando planos pagos ou créditos estiverem ativos, os valores aparecem no console e são processados via Stripe. Você pode gerenciar ou cancelar sua assinatura na página de cobrança a qualquer momento.",
        ],
      },
      {
        id: "disclaimers",
        heading: "7. Isenções e limitação de responsabilidade",
        paragraphs: [
          "O serviço hospedado é fornecido \"no estado em que se encontra\" e \"conforme disponível\". Respostas de IA podem conter imprecisões; você permanece responsável por validar decisões críticas de negócio.",
          "Na extensão máxima permitida em lei, a AIPay, Inc. não responde por danos indiretos ou lucros cessantes, e nossa responsabilidade total acumulada limita-se ao valor pago por você pelo serviço hospedado da Waka nos 12 meses anteriores ao evento (ou US$ 100 em uso gratuito).",
        ],
      },
      {
        id: "termination",
        heading: "8. Suspensão e encerramento",
        paragraphs: [
          "Você pode deixar de usar a Waka e desconectar seus canais a qualquer momento. Podemos suspender ou encerrar o acesso por exigência legal, prevenção de abuso ou violação material destes Termos. Exclusões de dados seguem nossa Política de Privacidade.",
        ],
      },
      {
        id: "contact",
        heading: "9. Alterações e contato",
        paragraphs: [
          "Podemos atualizar estes Termos periodicamente, atualizando a data no topo desta página. O uso contínuo após a vigência implica aceitação.",
          "AIPay, Inc. (dba AIsa) · E-mail: developer@aisa.one · Site: https://openwaka.com",
        ],
      },
    ],
    relatedTitle: "Páginas relacionadas",
    related: [
      { href: "/privacy", label: "Política de Privacidade" },
      { href: "/support", label: "Ajuda e Suporte" },
      { href: "/channels", label: "Abrir Apps de mensagem" },
    ],
  },
};

/** German uses the English original unchanged: legal text is not machine-translated (needs review by counsel). */
const TERMS: Record<Locale, InfoDocument> = { ...TERMS_TRANSLATED, de: TERMS_TRANSLATED.en };

const SUPPORT: Record<Locale, InfoDocument> = {
  en: {
    kicker: "Support",
    title: "Help & Support",
    subtitle:
      "Find setup instructions for Slack, Telegram and WhatsApp, troubleshoot a connection or contact support. You can get help without signing in.",
    tocTitle: "On this page",
    contactCard: {
      title: "Email support",
      body: "Include your workspace name, what happened and any error ID you saw.",
      emailLabel: SUPPORT_EMAIL,
      sla: "We usually reply within 1–2 business days, Monday through Friday.",
      ctaLabel: "Open Chat apps",
      ctaHref: "/channels",
    },
    sections: [
      {
        id: "install-slack",
        heading: "1. Connect Waka to Slack",
        paragraphs: [
          "Each Slack workspace can connect to one Waka team. A team admin can set up the connection in three steps.",
        ],
        steps: [
          {
            title: "Sign in to openwaka.com",
            body: "Open the Waka console and create or select your team.",
          },
          {
            title: "Connect your workspace",
            body: "In Chat apps (/channels), select Add to Slack. Review the permissions in Slack and approve the connection.",
          },
          {
            title: "Start chatting",
            body: "Select Open chat on the Slack card to send Waka a direct message. To ask in a channel, invite Waka to the channel and mention @Waka.",
          },
        ],
      },
      {
        id: "troubleshooting",
        heading: "2. Troubleshooting Slack",
        qa: [
          {
            q: "Why isn’t Waka replying in my channel?",
            a: "Enter /invite @Waka in the channel to invite Waka. Then check that your workspace is still connected at openwaka.com/channels.",
          },
          {
            q: "How does Waka match Slack members to my OpenWaka team?",
            a: "Waka checks for a team member with the same verified Slack email. If there’s no match, a full workspace member can join the team by sending a DM or mentioning @Waka. Guests need a matching team account. Bots, deleted accounts and users from other workspaces can’t start a request.",
          },
          {
            q: "How do I disconnect Slack and remove stored tokens?",
            a: "A team admin can select Disconnect on the Slack card at openwaka.com/channels. Waka immediately deletes the encrypted bot token and tries to uninstall the Slack app. You can check or remove the app in Slack’s workspace settings. To delete remaining Slack membership records or history, email developer@aisa.one. We complete these requests within 14 business days.",
          },
          {
            q: "My workspace says it is already connected to another team.",
            a: "One Slack workspace can connect to one OpenWaka team at a time. Disconnect it from the existing team first, or email developer@aisa.one if you need help locating the previous admin.",
          },
        ],
      },
      {
        id: "other-channels",
        heading: "3. Connecting Telegram and WhatsApp",
        bullets: [
          "To connect Telegram, select Link Telegram in Chat apps (/channels), then tap Start in Telegram within 10 minutes. Use Open chat to start a conversation or Unlink to disconnect.",
          "To connect WhatsApp, select Link WhatsApp in Chat apps (/channels) and send the one-time code to the business number. Unlinking deletes the WhatsApp history stored by Waka. Under Meta’s rules, AI chat is available for numbers from Brazil, Türkiye, the EU and the EEA. Scheduled results can only arrive within 24 hours of your last message.",
        ],
      },
      {
        id: "data-and-security",
        heading: "4. Security, Privacy & Data Deletion",
        paragraphs: [
          "Need to report a security issue or request deletion of your team's data? Email developer@aisa.one with your team name and verified admin email. We acknowledge security reports promptly and complete data deletion requests within 30 days.",
          "You can also reach AIsa directly at https://aisa.one/contact.",
        ],
      },
    ],
    relatedTitle: "Related pages",
    related: [
      { href: "/privacy", label: "Privacy Policy" },
      { href: "/terms", label: "Terms of Service" },
      { href: "/channels", label: "Open Chat apps" },
    ],
  },
  zh: {
    kicker: "帮助与支持",
    title: "帮助与支持",
    subtitle: "查看 Slack、Telegram 和 WhatsApp 的接入步骤，排查连接问题，或直接联系我们。查阅帮助和联系支持都无需登录。",
    tocTitle: "本页目录",
    contactCard: {
      title: "邮件联系我们",
      body: "请在邮件里写明工作区名称和遇到的问题。如果看到错误编号，也请一并附上。",
      emailLabel: SUPPORT_EMAIL,
      sla: "我们通常会在 1 至 2 个工作日内回复，工作日为周一至周五。",
      ctaLabel: "打开聊天应用",
      ctaHref: "/channels",
    },
    sections: [
      {
        id: "install-slack",
        heading: "1. 将 Waka 接入 Slack",
        paragraphs: ["每个 Slack 工作区一次只能连接一个 Waka 团队。团队管理员可以按以下三步完成接入。"],
        steps: [
          {
            title: "登录 openwaka.com",
            body: "进入 Waka 控制台，创建或选择你的团队。",
          },
          {
            title: "连接 Slack 工作区",
            body: "在「聊天应用」里点击「添加到 Slack」，然后在 Slack 中核对并批准 Waka 申请的权限。",
          },
          {
            title: "开始对话",
            body: "点击 Slack 卡片上的「打开聊天」，就能私信 Waka。想在频道里使用，先邀请 Waka 加入频道，再发消息时 @Waka。",
          },
        ],
      },
      {
        id: "troubleshooting",
        heading: "2. Slack 常见问题排查",
        qa: [
          {
            q: "在频道里 @Waka 没有回复怎么办？",
            a: "在频道里输入 /invite @Waka，邀请 Waka 加入。然后打开 openwaka.com/channels，确认工作区的状态是「已接入」。",
          },
          {
            q: "在 Slack 里使用 Waka，需要先加入团队吗？",
            a: "如果你在 Slack 验证过的邮箱与团队成员的邮箱一致，Waka 会使用已有账号。否则，工作区正式成员首次私信 Waka 或在频道里 @Waka 时，会自动加入团队。访客只有在邮箱匹配时才能使用。机器人、已删除的账号和其他工作区的用户无法发起请求。",
          },
          {
            q: "如何断开 Slack 连接并删除已保存的令牌？",
            a: "团队管理员可以打开 openwaka.com/channels，在 Slack 卡片上点击「解除接入」。Waka 会立即删除已加密保存的机器人令牌，并尝试从 Slack 卸载应用。你也可以在 Slack 工作区的应用设置里检查或手动卸载。如需删除通过 Slack 创建的成员记录或历史数据，请发邮件至 developer@aisa.one。我们会在 14 个工作日内处理完毕。",
          },
          {
            q: "提示工作区已连接到其他团队怎么办？",
            a: "一个 Slack 工作区同一时间只能绑定一个 OpenWaka 团队。请先在原团队断开连接，如需协助可发邮件至 developer@aisa.one。",
          },
        ],
      },
      {
        id: "other-channels",
        heading: "3. Telegram 与 WhatsApp 使用帮助",
        bullets: [
          "要关联 Telegram，请在「聊天应用」里点击「关联 Telegram」，并在 10 分钟内打开 Telegram，点 Start。关联后可点击「打开聊天」开始对话，也可以随时「取消关联」。",
          "要关联 WhatsApp，请在「聊天应用」里点击「关联 WhatsApp」，向企业号码发送一次性关联码。取消关联会立即删除 Waka 保存的 WhatsApp 聊天记录。根据 Meta 的规定，AI 对话支持巴西、土耳其、欧盟及欧洲经济区的号码。定时任务结果只能在你上次发消息后的 24 小时内送达。",
        ],
      },
      {
        id: "data-and-security",
        heading: "4. 安全报告与数据删除",
        paragraphs: [
          "如需报告安全问题或申请删除团队数据，请用已验证的管理员邮箱发邮件至 developer@aisa.one，并注明团队名称。我们会优先处理安全问题，在 30 天内完成数据删除请求。",
          "你也可以通过 https://aisa.one/contact 联系 AIsa 团队。",
        ],
      },
    ],
    relatedTitle: "相关页面",
    related: [
      { href: "/privacy", label: "隐私政策" },
      { href: "/terms", label: "服务条款" },
      { href: "/channels", label: "打开聊天应用" },
    ],
  },
  "pt-BR": {
    kicker: "Suporte",
    title: "Ajuda e Suporte",
    subtitle:
      "Veja como conectar o Slack, o Telegram ou o WhatsApp, resolva problemas de conexão ou fale com o suporte. Para pedir ajuda, você não precisa entrar na conta.",
    tocTitle: "Nesta página",
    contactCard: {
      title: "Fale com o suporte por e-mail",
      body: "Informe o nome do workspace, descreva o problema e inclua o código de erro, se houver.",
      emailLabel: SUPPORT_EMAIL,
      sla: "Costumamos responder em um ou dois dias úteis, de segunda a sexta.",
      ctaLabel: "Abrir Apps de mensagens",
      ctaHref: "/channels",
    },
    sections: [
      {
        id: "install-slack",
        heading: "1. Conectar a Waka ao Slack",
        paragraphs: ["Cada workspace do Slack pode ser conectado a uma equipe da Waka por vez. Um administrador da equipe pode fazer a conexão em três passos."],
        steps: [
          {
            title: "Entre em openwaka.com",
            body: "Abra o console da Waka e crie ou selecione sua equipe.",
          },
          {
            title: "Conecte o workspace",
            body: "Em Apps de mensagens, clique em Adicionar ao Slack. Confira e aprove as permissões solicitadas no Slack.",
          },
          {
            title: "Comece a conversar",
            body: "No cartão do Slack, clique em Abrir conversa para mandar uma mensagem direta à Waka. Para usar um canal, convide a Waka e marque @Waka na mensagem.",
          },
        ],
      },
      {
        id: "troubleshooting",
        heading: "2. Solução de problemas no Slack",
        qa: [
          {
            q: "Por que a Waka não responde quando marco @Waka em um canal?",
            a: "Digite /invite @Waka para convidar a Waka para o canal. Depois, confira em openwaka.com/channels se o workspace continua conectado.",
          },
          {
            q: "Preciso entrar na equipe antes de usar a Waka no Slack?",
            a: "Se o e-mail verificado no Slack corresponder ao de uma conta da equipe, a Waka usa essa conta. Caso contrário, membros plenos do workspace entram na equipe ao enviar a primeira mensagem direta ou marcar @Waka. Convidados precisam ter um e-mail correspondente. Bots, contas excluídas e pessoas de outros workspaces não podem iniciar pedidos.",
          },
          {
            q: "Como desconectar o Slack e remover os tokens salvos?",
            a: "Um administrador pode clicar em Desconectar no cartão do Slack em openwaka.com/channels. A Waka exclui imediatamente o token criptografado do bot e tenta desinstalar o app. Confira a remoção ou desinstale o app nas configurações do Slack. Para excluir registros de membros criados pelo Slack ou o histórico restante, escreva para developer@aisa.one. Concluímos a exclusão em até 14 dias úteis.",
          },
          {
            q: "Aparece que o workspace já está conectado a outra equipe.",
            a: "Cada workspace do Slack pode ficar vinculado a uma equipe por vez. Desconecte-o na equipe anterior ou escreva para developer@aisa.one para ajuda.",
          },
        ],
      },
      {
        id: "other-channels",
        heading: "3. Ajuda para Telegram e WhatsApp",
        bullets: [
          "Para conectar o Telegram, abra Apps de mensagens, clique em Vincular Telegram e toque em Start no Telegram em até 10 minutos. Depois, use Abrir conversa para falar com a Waka ou Desvincular para desconectar sua conta.",
          "Para conectar o WhatsApp, clique em Vincular WhatsApp em Apps de mensagens e envie o código de uso único ao número comercial. Desvincular a conta apaga o histórico do WhatsApp salvo na Waka. Pelas regras da Meta, o chat com IA aceita números do Brasil, da Turquia, da UE e do EEE. Relatórios agendados só podem chegar até 24 horas após sua última mensagem.",
        ],
      },
      {
        id: "data-and-security",
        heading: "4. Segurança, privacidade e exclusão de dados",
        paragraphs: [
          "Para relatar uma vulnerabilidade ou pedir exclusão dos dados da sua equipe, escreva para developer@aisa.one usando o e-mail verificado do administrador com o nome da equipe. Relatos de segurança têm prioridade e exclusões são concluídas em até 30 dias.",
          "Você também pode falar com a AIsa em https://aisa.one/contact.",
        ],
      },
    ],
    relatedTitle: "Páginas relacionadas",
    related: [
      { href: "/privacy", label: "Política de Privacidade" },
      { href: "/terms", label: "Termos de Serviço" },
      { href: "/channels", label: "Abrir Apps de mensagem" },
    ],
  },
  de: {
    kicker: "Support",
    title: "Hilfe und Support",
    subtitle:
      "Hier finden Sie Einrichtungsanleitungen für Slack, Telegram und WhatsApp, Hilfe bei Verbindungsproblemen und den direkten Kontakt zum Support. Sie erhalten Hilfe auch ohne Anmeldung.",
    tocTitle: "Auf dieser Seite",
    contactCard: {
      title: "E-Mail-Support",
      body: "Nennen Sie den Namen Ihres Workspaces, was passiert ist und eine eventuell angezeigte Fehler-ID.",
      emailLabel: SUPPORT_EMAIL,
      sla: "Wir antworten in der Regel innerhalb von 1–2 Werktagen, Montag bis Freitag.",
      ctaLabel: "Chat-Apps öffnen",
      ctaHref: "/channels",
    },
    sections: [
      {
        id: "install-slack",
        heading: "1. Waka mit Slack verbinden",
        paragraphs: [
          "Jeder Slack-Workspace kann mit einem Waka-Team verbunden werden. Ein Team-Admin richtet die Verbindung in drei Schritten ein.",
        ],
        steps: [
          {
            title: "Bei openwaka.com anmelden",
            body: "Öffnen Sie die Waka-Konsole und erstellen oder wählen Sie Ihr Team.",
          },
          {
            title: "Workspace verbinden",
            body: "Wählen Sie unter „Chat-Apps“ (/channels) die Option „Zu Slack hinzufügen“. Prüfen Sie die Berechtigungen in Slack und geben Sie die Verbindung frei.",
          },
          {
            title: "Loschatten",
            body: "Wählen Sie auf der Slack-Karte „Chat öffnen“, um Waka eine Direktnachricht zu senden. Für Fragen in einem Kanal laden Sie Waka in den Kanal ein und erwähnen @Waka.",
          },
        ],
      },
      {
        id: "troubleshooting",
        heading: "2. Fehlerbehebung für Slack",
        qa: [
          {
            q: "Warum antwortet Waka in meinem Kanal nicht?",
            a: "Geben Sie im Kanal /invite @Waka ein, um Waka einzuladen. Prüfen Sie anschließend unter openwaka.com/channels, ob Ihr Workspace noch verbunden ist.",
          },
          {
            q: "Wie ordnet Waka Slack-Mitglieder meinem OpenWaka-Team zu?",
            a: "Waka prüft, ob es ein Teammitglied mit derselben bestätigten Slack-E-Mail-Adresse gibt. Falls nicht, kann ein reguläres Workspace-Mitglied dem Team beitreten, indem es Waka eine Direktnachricht sendet oder @Waka erwähnt. Gäste benötigen ein passendes Teamkonto. Bots, gelöschte Konten und Nutzer aus anderen Workspaces können keine Anfragen starten.",
          },
          {
            q: "Wie trenne ich Slack und entferne gespeicherte Tokens?",
            a: "Ein Team-Admin kann auf der Slack-Karte unter openwaka.com/channels auf „Trennen“ klicken. Waka löscht den verschlüsselten Bot-Token sofort und versucht, die Slack-App zu deinstallieren. Sie können die App auch in den Workspace-Einstellungen von Slack prüfen oder entfernen. Um verbleibende Slack-Mitgliedsdaten oder den Verlauf löschen zu lassen, schreiben Sie an developer@aisa.one. Wir bearbeiten solche Anfragen innerhalb von 14 Werktagen.",
          },
          {
            q: "Mein Workspace meldet, dass er bereits mit einem anderen Team verbunden ist.",
            a: "Ein Slack-Workspace kann jeweils nur mit einem OpenWaka-Team verbunden sein. Trennen Sie ihn zuerst vom bisherigen Team, oder schreiben Sie an developer@aisa.one, wenn Sie Hilfe beim Auffinden des bisherigen Admins benötigen.",
          },
        ],
      },
      {
        id: "other-channels",
        heading: "3. Telegram und WhatsApp verbinden",
        bullets: [
          "Um Telegram zu verbinden, wählen Sie unter „Chat-Apps“ (/channels) die Option „Telegram verknüpfen“ und tippen Sie innerhalb von 10 Minuten in Telegram auf Start. Über „Chat öffnen“ starten Sie eine Unterhaltung, über „Verknüpfung aufheben“ trennen Sie die Verbindung.",
          "Um WhatsApp zu verbinden, wählen Sie unter „Chat-Apps“ (/channels) die Option „WhatsApp verknüpfen“ und senden Sie den Einmalcode an die Geschäftsnummer. Beim Aufheben der Verknüpfung wird der bei Waka gespeicherte WhatsApp-Verlauf gelöscht. Nach den Regeln von Meta ist der KI-Chat für Nummern aus Brasilien, der Türkei, der EU und dem EWR verfügbar. Ergebnisse geplanter Aufgaben können nur innerhalb von 24 Stunden nach Ihrer letzten Nachricht zugestellt werden.",
        ],
      },
      {
        id: "data-and-security",
        heading: "4. Sicherheit, Datenschutz und Datenlöschung",
        paragraphs: [
          "Möchten Sie ein Sicherheitsproblem melden oder die Löschung Ihrer Teamdaten beantragen? Schreiben Sie mit Ihrem Teamnamen und einer bestätigten Admin-E-Mail-Adresse an developer@aisa.one. Sicherheitsmeldungen bestätigen wir umgehend, und Löschanfragen schließen wir innerhalb von 30 Tagen ab.",
          "Sie erreichen AIsa außerdem direkt unter https://aisa.one/contact.",
        ],
      },
    ],
    relatedTitle: "Verwandte Seiten",
    related: [
      { href: "/privacy", label: "Datenschutzerklärung" },
      { href: "/terms", label: "Nutzungsbedingungen" },
      { href: "/channels", label: "Chat-Apps öffnen" },
    ],
  },
};

export function getInfoDocument(page: InfoPageId, locale: Locale): InfoDocument {
  if (page === "privacy") return PRIVACY[locale];
  if (page === "terms") return TERMS[locale];
  if (page === "security") return SECURITY[locale];
  return SUPPORT[locale];
}
