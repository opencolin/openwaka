import type { InfoDocument } from "@/components/landing/legal-content";
import type { Locale } from "@/lib/locale";

/**
 * The `/security` page. Every statement comes from the product manual (knowledge/manual: data-and-privacy,
 * connected-accounts, approvals, who-can-use-waka) or the Privacy Policy; change them together.
 */
export const SECURITY: Record<Locale, InfoDocument> = {
  en: {
    kicker: "Security",
    title: "Security & trust",
    subtitle:
      "Learn who can see your conversations, which accounts Waka can use and when it needs your approval.",
    tocTitle: "On this page",
    sections: [
      {
        id: "private-and-team",
        heading: "Private and shared spaces",
        paragraphs: [
          "Each team has its own workspace. Within it, every member has a private space. Team admins can’t read your private chats, files or personal memory, or use your private connections.",
        ],
        bullets: [
          "Your private conversations, files, personal accounts, memories and personal tasks belong to you. By default, teammates share context in Slack channel and group DM threads. Only the requester can approve an action.",
          "Everyone in a Slack channel can read messages and replies in that channel, including Waka’s. For a private request, send Waka a direct message.",
          "Members share the team’s files, skills, connected accounts, memory and scheduled tasks.",
          "Personal memory is used only in your one-to-one chats. In Slack channels Waka uses team and channel memory, never anyone's personal memory.",
          "A Doc published with Waka is visible to team members only, until its creator or an admin makes it public.",
        ],
      },
      {
        id: "connected-accounts",
        heading: "Connected accounts",
        paragraphs: [
          "Waka can access your store, email and other services through accounts you connect in Integrations. The permissions on each account determine what Waka can do.",
        ],
        bullets: [
          "Any member can add a personal account. Only that member can see, use, reconnect or disconnect it.",
          "Only admins can add a team account. Everyone on the team can use it.",
          "Scheduled team tasks use only team accounts, never anyone's private account.",
          "If the kind of account you requested is unavailable, Waka asks before switching between a personal and a team account.",
          "Do not send passwords in chat. Accounts are connected on the Integrations page, and Waka does not save passwords to memory.",
        ],
      },
      {
        id: "approvals",
        heading: "When Waka needs approval",
        paragraphs: [
          "Waka waits for approval before taking certain actions. If you decline, the action stops. These rules apply regardless of how a request is phrased.",
        ],
        bullets: [
          "Waka asks before sending email or taking an action a service marks as destructive. It also asks before using a custom MCP tool unless the tool is marked read-only.",
          "Creating a scheduled task usually requires approval, with an exception for short personal follow-ups. Permanently cancelling a task always requires approval.",
          "By default, Waka asks before paid lookups exceed US$0.30 per request. If you’ve approved a budget, the remaining amount determines when Waka asks again.",
          "Only the requester can approve an action. That approval applies to that action alone.",
          "If a scheduled task reaches a step that needs approval, Waka blocks that step.",
        ],
      },
      {
        id: "who-can-use-waka",
        heading: "Who can use Waka",
        paragraphs: [
          "Waka checks the sender and their team before handling a request. A request can only run on behalf of a team member.",
        ],
        bullets: [
          "To use WhatsApp or Telegram, link your account in Chat apps. Waka only responds in private chats on these apps.",
          "Full members of a connected Slack workspace can use Waka. Guests need a verified Slack email that matches an existing team member’s account.",
          "People from another Slack workspace, including in Slack Connect channels, cannot start a request. In a channel shared with another organization, Waka uses only that channel's memory.",
        ],
      },
      {
        id: "your-data",
        heading: "Your data",
        paragraphs: [
          "The hosted service at openwaka.com is covered by the Privacy Policy, which explains what is stored, how long it is kept and how to request account or team deletion. If your organization runs its own installation, its administrator is responsible for your data.",
          "You can remove a memory, delete Docs you created, disconnect personal accounts, unlink WhatsApp or Telegram, or leave a team. Admins can delete the entire team. Unlinking WhatsApp deletes the chat history stored by Waka. Disconnecting Slack removes the stored authorization.",
        ],
      },
    ],
    relatedTitle: "Related pages",
    related: [
      { href: "/privacy", label: "Privacy Policy" },
      { href: "/terms", label: "Terms of Service" },
      { href: "/support", label: "Help & Support" },
    ],
  },
  zh: {
    kicker: "安全",
    title: "安全与信任",
    subtitle: "谁能看到你的聊天记录？Waka 可以使用哪些账号？哪些操作必须由你确认？",
    tocTitle: "本页目录",
    sections: [
      {
        id: "private-and-team",
        heading: "个人空间和团队空间",
        paragraphs: [
          "不同团队的工作区彼此独立。每位成员都有自己的个人空间。即使是团队管理员，也无法在 Waka 里查看你的私聊记录、私人文件或个人记忆，更不能使用你的个人账号。",
        ],
        bullets: [
          "你的私聊、私人文件、个人账号、个人记忆和个人定时任务都归你管理。默认情况下，同事在 Slack 频道和群聊的同一话题里共享上下文。只有发起人能批准操作。",
          "Slack 频道里的所有人都能看到你发在频道里的消息和 Waka 的回复，包括话题下的跟帖。涉及私人信息时，请私信 Waka。",
          "团队成员可以共用团队文件、技能、账号、记忆和定时任务。",
          "只有在私聊时，Waka 才会使用你的个人记忆。在 Slack 频道里，Waka 只会参考团队和频道的记忆。",
          "用 Waka 发布的在线文档默认仅团队成员可见。创建者或管理员可以将文档设为公开。",
        ],
      },
      {
        id: "connected-accounts",
        heading: "已连接的账号",
        paragraphs: ["Waka 通过你在「集成」中连接的账号访问店铺、邮箱等服务。Waka 只能在这些账号的权限范围内操作。"],
        bullets: [
          "每位成员都可以连接个人账号。只有本人能查看、使用、重新连接或断开这些账号。",
          "只有管理员可以添加团队账号。团队成员都能使用这些账号。",
          "团队定时任务只能使用团队账号。",
          "如果指定类型的账号不可用，Waka 会先征求你的同意，再切换到其他类型的账号。",
          "请在「集成」里连接账号，不要在聊天中发送密码。Waka 不会把密码存入记忆。",
        ],
      },
      {
        id: "approvals",
        heading: "哪些操作需要审批？",
        paragraphs: ["遇到需要审批的操作，Waka 会等你确认。你拒绝后，操作就不会执行。聊天指令无法跳过这些规则。"],
        bullets: [
          "发送邮件、执行服务标记为破坏性的操作，或调用未标明只读的自定义 MCP 工具，都需要审批。",
          "创建定时任务通常需要审批，短期的个人跟进提醒除外。永久取消定时任务也需要审批。",
          "默认情况下，一次请求的付费数据查询合计超过 0.30 美元，就需要审批。已批准预算的，按剩余预算判断。",
          "只有发起请求的人能批准操作。每次批准仅对当前操作有效。",
          "定时任务运行时，如果某一步需要审批，Waka 会阻止这一步。",
        ],
      },
      {
        id: "who-can-use-waka",
        heading: "谁能使用 Waka？",
        paragraphs: ["Waka 会先核对发件人的身份和所属团队。只有确认对方是团队成员后，Waka 才会处理请求。"],
        bullets: [
          "使用 WhatsApp 或 Telegram 前，请先在「聊天应用」里关联个人账号。这两个应用只支持私聊。",
          "Slack 工作区接入后，正式成员即可使用。访客只有在已验证的 Slack 邮箱与现有团队成员的邮箱匹配时才能使用。",
          "其他 Slack 工作区的用户无法发起请求，Slack Connect 频道也不例外。在与其他组织共享的频道里，Waka 只使用该频道的记忆。",
        ],
      },
      {
        id: "your-data",
        heading: "你的数据",
        paragraphs: [
          "使用 openwaka.com 托管服务时，你可以在《隐私政策》中查看我们保存哪些数据、保存多久，以及如何申请删除账号或团队。如果团队自行部署 Waka，数据由你们的部署管理员负责管理。",
          "你可以删除个人记忆和自己创建的在线文档，断开个人账号，取消关联 WhatsApp 或 Telegram，或退出团队。管理员还可以删除整个团队。取消关联 WhatsApp 会删除 Waka 保存的 WhatsApp 聊天记录。断开 Slack 会删除已保存的授权信息。",
        ],
      },
    ],
    relatedTitle: "相关页面",
    related: [
      { href: "/privacy", label: "隐私政策" },
      { href: "/terms", label: "服务条款" },
      { href: "/support", label: "帮助与支持" },
    ],
  },
  "pt-BR": {
    kicker: "Segurança",
    title: "Segurança e confiança",
    subtitle:
      "Saiba quem pode ver suas conversas, quais contas a Waka pode acessar e quando ela precisa da sua autorização.",
    tocTitle: "Nesta página",
    sections: [
      {
        id: "private-and-team",
        heading: "Espaço pessoal e espaço da equipe",
        paragraphs: [
          "Cada equipe tem um espaço próprio e cada pessoa tem uma área privada. Nem os administradores da equipe podem ler suas conversas privadas, abrir seus arquivos pessoais, consultar sua memória pessoal ou usar suas contas particulares.",
        ],
        bullets: [
          "Suas conversas privadas, arquivos, contas pessoais, memórias e tarefas pessoais pertencem a você. Por padrão, colegas compartilham o contexto das threads em canais e DMs em grupo do Slack. Só quem fez o pedido pode aprovar uma ação.",
          "As mensagens que você envia em um canal do Slack e as respostas da Waka ficam visíveis para todos no canal. Para tratar de um assunto privado, mande uma mensagem direta.",
          "A equipe compartilha arquivos, habilidades, contas conectadas, memória e tarefas agendadas de uso coletivo.",
          "A memória pessoal só é usada nas suas conversas individuais. Em canais do Slack, a Waka usa a memória da equipe e do canal, nunca a memória pessoal de alguém.",
          "Os documentos publicados na Waka ficam visíveis apenas para a equipe. Quem criou o documento ou um administrador pode torná-lo público.",
        ],
      },
      {
        id: "connected-accounts",
        heading: "Contas conectadas",
        paragraphs: [
          "A Waka acessa a loja, o e-mail e outros serviços pelas contas vinculadas em Integrações. As permissões de cada conta determinam o que a Waka pode fazer.",
        ],
        bullets: [
          "Qualquer membro pode conectar uma conta pessoal. Só essa pessoa pode ver, usar, reconectar ou desconectar a conta.",
          "Apenas administradores podem conectar contas da equipe. Todos os membros podem usá-las.",
          "As tarefas agendadas da equipe usam apenas as contas compartilhadas.",
          "Se o tipo de conta solicitado não estiver disponível, a Waka pede sua autorização antes de trocar uma conta pessoal por uma da equipe ou vice-versa.",
          "Não envie senhas no chat. As contas são conectadas na página Integrações, e a Waka não guarda senhas na memória.",
        ],
      },
      {
        id: "approvals",
        heading: "Quando a Waka pede autorização",
        paragraphs: [
          "Algumas ações só começam com sua aprovação. Se você recusar, a Waka não executa a ação. Essas regras valem independentemente de como o pedido foi escrito.",
        ],
        bullets: [
          "A Waka pede autorização para enviar e-mails, executar ações que o serviço classifica como destrutivas ou usar ferramentas de um servidor MCP personalizado sem a indicação de somente leitura.",
          "Criar uma tarefa agendada exige aprovação, com exceção de lembretes pessoais de curto prazo. Cancelar uma tarefa em definitivo também exige aprovação.",
          "Por padrão, a Waka pede autorização para consultas pagas acima de US$ 0,30 por pedido. Se você já aprovou um orçamento, vale o saldo restante.",
          "Só quem fez o pedido pode autorizar a ação. A aprovação vale apenas para aquela ação.",
          "Se uma etapa de uma tarefa agendada exigir aprovação, a Waka bloqueia essa etapa.",
        ],
      },
      {
        id: "who-can-use-waka",
        heading: "Quem pode usar a Waka",
        paragraphs: [
          "A Waka verifica quem enviou a mensagem e a qual equipe a pessoa pertence. Ela só atende a pedidos de membros da equipe.",
        ],
        bullets: [
          "Para usar o WhatsApp ou o Telegram, vincule sua conta em Apps de mensagens. Nos dois apps, a Waka só atende em conversas privadas.",
          "No Slack, todos os membros plenos do workspace conectado podem usar a Waka. Convidados só têm acesso se o e-mail verificado no Slack corresponder ao de uma conta que já pertence à equipe.",
          "Pessoas de outro workspace do Slack, inclusive em canais do Slack Connect, não podem iniciar pedidos. Num canal compartilhado com outra organização, a Waka usa só a memória daquele canal.",
        ],
      },
      {
        id: "your-data",
        heading: "Seus dados",
        paragraphs: [
          "A Política de Privacidade de openwaka.com explica quais dados são armazenados, por quanto tempo e como pedir a exclusão de uma conta ou equipe. Se sua organização hospeda a Waka, o administrador da instalação é responsável pelos dados.",
          "Você pode apagar uma memória ou um documento que criou, desconectar contas pessoais, desvincular o WhatsApp ou o Telegram e sair de uma equipe. Administradores podem excluir a equipe inteira. Desvincular o WhatsApp apaga o histórico de conversas salvo na Waka. Desconectar o Slack remove a autorização de acesso salva.",
        ],
      },
    ],
    relatedTitle: "Páginas relacionadas",
    related: [
      { href: "/privacy", label: "Política de Privacidade" },
      { href: "/terms", label: "Termos de Serviço" },
      { href: "/support", label: "Ajuda e suporte" },
    ],
  },
  de: {
    kicker: "Sicherheit",
    title: "Sicherheit und Vertrauen",
    subtitle:
      "Waka arbeitet in Ihrem Team mit Ihren Konten. Deshalb hält Waka Privates privat, handelt nur mit Zugriffen, die Sie bereits haben, und fragt vor jeder riskanten Aktion nach.",
    tocTitle: "Auf dieser Seite",
    sections: [
      {
        id: "private-and-team",
        heading: "Ihr Bereich und der Bereich des Teams",
        paragraphs: [
          "Waka führt für jedes Mitglied einen privaten Bereich und für das Team einen gemeinsamen Bereich. Jedes Team ist von allen anderen Teams getrennt. Team-Admins verwalten das Team, nicht Ihren privaten Bereich: In Waka können sie Ihre privaten Dateien nicht öffnen, Ihre privaten Konten nicht nutzen und weder Ihr persönliches Gedächtnis noch Ihre Unterhaltungen lesen.",
        ],
        bullets: [
          "Ihre privaten Chats, Dateien, persönlichen Konten, Erinnerungen und Aufgaben gehören Ihnen. In Slack-Kanälen und Gruppennachrichten teilen Teammitglieder standardmäßig den Kontext eines Threads. Nur die anfragende Person kann eine Aktion freigeben.",
          "Was Sie in einem Slack-Kanal oder -Thread schreiben, und die Antworten von Waka dort, sind für alle im Kanal sichtbar, wie jede Slack-Nachricht. Stellen Sie private Anfragen per Direktnachricht oder in Ihrer Einzelunterhaltung.",
          "Dem Team gehören: Dateien, Skills, verbundene Konten, Gedächtnis und geplante Aufgaben des Teams.",
          "Das persönliche Gedächtnis wird nur in Ihren Einzelunterhaltungen verwendet. In Slack-Kanälen nutzt Waka das Gedächtnis des Teams und des Kanals, nie das persönliche Gedächtnis einer Person.",
          "Ein mit Waka veröffentlichtes Dokument ist nur für das Team sichtbar, bis die Person, die es erstellt hat, oder ein Admin es öffentlich macht.",
        ],
      },
      {
        id: "connected-accounts",
        heading: "Verbundene Konten",
        paragraphs: [
          "Waka nutzt Shop, E-Mail und andere Dienste nur über die Konten, die Sie auf der Seite Integrationen verbunden haben. Jede Aktion läuft nur mit den Zugriffen, die diese Konten bereits haben.",
        ],
        bullets: [
          "Private Konten: Jedes Mitglied kann sie hinzufügen, und nur diese Person kann sie nutzen, neu verbinden oder trennen. Sonst sieht sie niemand im Team, auch nicht die Admins.",
          "Team-Konten: Nur Admins fügen sie hinzu. Alle Mitglieder können sie nutzen, ebenso die geplanten Aufgaben des Teams.",
          "Geplante Aufgaben des Teams nutzen nur Team-Konten, nie das private Konto einer Person.",
          "Waka wechselt nie von selbst auf eine andere Kontoart. Gibt es keines der gewünschten Art, fragt Waka vorher nach.",
          "Senden Sie keine Passwörter im Chat. Konten werden auf der Seite Integrationen verbunden, und Waka speichert keine Passwörter im Gedächtnis.",
        ],
      },
      {
        id: "approvals",
        heading: "Freigabe vor riskanten Aktionen",
        paragraphs: [
          "Vor bestimmten Aktionen hält Waka an und fragt nach. Die Aktion beginnt erst nach Ihrer Antwort und läuft nie, wenn Sie ablehnen. Feste Regeln legen fest, wann gefragt wird. Waka lässt sich also nicht überreden, die Frage zu überspringen.",
        ],
        bullets: [
          "Das Senden von E-Mails, Aktionen, die der verbundene Dienst als zerstörerisch kennzeichnet, sowie eigene MCP-Tools, die nicht als schreibgeschützt (nur lesend) markiert sind.",
          "Das Anlegen einer geplanten Aufgabe (außer einer kurzen persönlichen Erinnerung) sowie das endgültige Abbrechen einer geplanten Aufgabe.",
          "Kostenpflichtige Abfragen über 0,30 US$ pro Anfrage (Standard) oder über dem freigegebenen Budget.",
          "Nur wer die Anfrage gestellt hat, kann freigeben, und die Freigabe einer Aktion gilt nicht für die nächsten.",
          "Geplante Aufgaben laufen ohne Person, die freigeben könnte. Eine Aktion mit Freigabepflicht wird deshalb in einem geplanten Lauf abgelehnt.",
        ],
      },
      {
        id: "who-can-use-waka",
        heading: "Wer Waka nutzen kann",
        paragraphs: [
          "Waka arbeitet für die Mitglieder Ihres Teams und für niemanden sonst. Bevor Waka etwas mit einer Nachricht tut, prüft Waka, wer sie gesendet hat und zu welchem Team die Person gehört. Erkennt Waka kein Mitglied, läuft keine Anfrage.",
        ],
        bullets: [
          "WhatsApp und Telegram: nur Mitglieder, die ihr Konto auf der Seite Chat-Apps verknüpft haben, und nur in privaten Unterhaltungen.",
          "Slack: Personen aus dem Workspace, den ein Team-Admin verbunden hat. Slack-Gäste können Waka nicht nutzen, es sei denn, die in Slack bestätigte E-Mail-Adresse passt zu einem Konto, das bereits im Team ist.",
          "Personen aus einem anderen Slack-Workspace, auch in Slack-Connect-Kanälen, können keine Anfragen starten. In einem Kanal, den Sie mit einer anderen Organisation teilen, nutzt Waka nur das Gedächtnis dieses Kanals.",
        ],
      },
      {
        id: "your-data",
        heading: "Ihre Daten",
        paragraphs: [
          "Für den gehosteten Dienst auf openwaka.com gilt die Datenschutzerklärung. Sie erklärt, was gespeichert wird, wie lange und wie Sie die Löschung Ihres Kontos oder Teams beantragen. Betreibt Ihre Organisation eine eigene Installation, ist deren Administrator für Ihre Daten verantwortlich.",
          "Sie können Waka bitten, einen Gedächtniseintrag zu löschen, von Ihnen erstellte Dokumente zu löschen, private Konten zu trennen, WhatsApp oder Telegram zu entkoppeln und das Team zu verlassen. Admins können das ganze Team löschen. Das Entkoppeln von WhatsApp löscht den gespeicherten Gesprächsverlauf, und das Trennen von Slack löscht den gespeicherten Slack-Zugriff.",
        ],
      },
    ],
    relatedTitle: "Verwandte Seiten",
    related: [
      { href: "/privacy", label: "Datenschutzerklärung" },
      { href: "/terms", label: "Nutzungsbedingungen" },
      { href: "/support", label: "Hilfe und Support" },
    ],
  },
};
