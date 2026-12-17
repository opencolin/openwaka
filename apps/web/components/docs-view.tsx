"use client";

import { useEffect, useState } from "react";

import { WakaDocLineIcon } from "@/components/waka-doc-icon";
import { ArrowDownWideNarrow, ChevronLeft, ChevronRight, Download, FileDown, MoreHorizontal, Pencil, Share2, Trash2, X } from "lucide-react";
import { toast } from "sonner";

import { DocManageDialog } from "@/components/doc-actions";
import { DocShareDialog } from "@/components/doc-share-dialog";
import { DocCreator, DocVisibility, formatDocDate, formatDocTime, localTimeZone, useDocDownload, useDocsText } from "@/components/docs-ui";
import { PageHeader, PageLoadError, SearchInput } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useWorkbenchOrg } from "@/components/workbench-state";
import { docsRequest, type DocRow } from "@/lib/docs-client";
import { useOrgResource } from "@/lib/org-data";
import { docReaderPath } from "@/lib/doc-path";

/** Server page size (listDocs default). */
const PAGE = 30;
/** Desktop columns: document, creator, sharing, created, actions. Mobile stacks the same cells. */
const GRID = "xl:grid-cols-[minmax(0,1fr)_168px_160px_190px_72px]";
const ALL = "all";

type Sort = "updated" | "created";
type Listing = { items: DocRow[]; nextOffset: number | null; total: number; creators: { id: string; name: string | null }[] };
type Managing = { doc: DocRow; action: "rename" | "delete" };

export function DocsView({ publicOrigin }: { publicOrigin: string | null }) {
  const { orgId } = useWorkbenchOrg();
  return orgId ? <DocsDirectory key={orgId} orgId={orgId} publicOrigin={publicOrigin} /> : null;
}

function DocsDirectory({ orgId, publicOrigin }: { orgId: string; publicOrigin: string | null }) {
  const { tr, docsTitle } = useDocsText();
  const [query, setQuery] = useState("");
  /** The search box; the list follows it 250 ms after the last keystroke. */
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [sort, setSort] = useState<Sort>("updated");
  const [visibility, setVisibility] = useState("");
  const [creator, setCreator] = useState("");
  const [managing, setManaging] = useState<Managing | null>(null);
  const [sharing, setSharing] = useState<DocRow | null>(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem("docs-return") ?? "null");
      sessionStorage.removeItem("docs-return");
      if (saved?.orgId === orgId) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- Restore browser-only state after hydration.
        setQuery(saved.query);
        setSearch(saved.query);
        setOffset(saved.offset);
        setSort(saved.sort);
        setVisibility(saved.visibility);
        setCreator(saved.creator);
      }
    } catch {
      /* Browsing works without session storage. */
    }
  }, [orgId]);

  function remember() {
    try {
      sessionStorage.setItem("docs-return", JSON.stringify({ orgId, query, offset, sort, visibility, creator }));
    } catch {
      /* Optional navigation state. */
    }
  }

  useEffect(() => {
    if (search === query) return;
    const timer = window.setTimeout(() => {
      setQuery(search);
      setOffset(0);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search, query]);

  const url = `/api/orgs/${orgId}/docs?query=${encodeURIComponent(query)}&offset=${offset}&sort=${sort}${visibility ? `&visibility=${visibility}` : ""}${creator ? `&creator=${encodeURIComponent(creator)}` : ""}`;
  // The last results stay on screen while the next ones load, instead of flashing the skeleton.
  const { data, error, reload } = useOrgResource({ key: url, load: () => docsRequest<Listing>(url) }, { keepPreviousData: true });
  const rows = data?.items ?? [];
  const filtered = Boolean(query || visibility || creator);

  // A page emptied by deletion falls back to the last page that still has rows.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- The server's page result tells us when to reload at an earlier offset.
    if (data && offset > 0 && !data.items.length) setOffset(Math.max(0, Math.ceil(data.total / PAGE) * PAGE - PAGE));
  }, [data, offset]);

  const sortLabel = (value: unknown) => (value === "created" ? tr("Recently created", "最近创建", "Criados recentemente", "Zuletzt erstellt") : tr("Recently updated", "最近更新", "Atualizados recentemente", "Zuletzt aktualisiert"));
  const visibilityLabel = (value: unknown) =>
    value === "team" ? tr("Team only", "仅团队可见", "Somente a equipe", "Nur Team") : value === "public" ? tr("Public", "已公开分享", "Público", "Öffentlich") : tr("All sharing", "全部分享", "Todas as visibilidades", "Alle Freigaben");
  const creatorLabel = (value: unknown) => {
    if (!value || value === ALL) return tr("All creators", "所有创建者", "Todos os criadores", "Alle Ersteller");
    const found = data?.creators.find((item) => item.id === value);
    return found?.name || tr("Deleted user", "已删除用户", "Usuário excluído", "Gelöschter Nutzer");
  };

  const filters = (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2 xl:ml-auto xl:flex xl:items-center">
      <Select
        value={visibility || ALL}
        onValueChange={(next) => {
          setVisibility(next === "team" || next === "public" ? next : "");
          setOffset(0);
        }}
      >
        <SelectTrigger className="h-[38px] w-full min-w-0 xl:w-36" aria-label={tr("Filter sharing", "按分享状态筛选", "Filtrar por visibilidade", "Nach Freigabe filtern")}>
          <SelectValue>{visibilityLabel}</SelectValue>
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false} align="end" className="min-w-44">
          {[ALL, "team", "public"].map((value) => (
            <SelectItem key={value} value={value}>
              {visibilityLabel(value)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select
        value={creator || ALL}
        onValueChange={(next) => {
          setCreator(typeof next === "string" && next !== ALL ? next : "");
          setOffset(0);
        }}
      >
        <SelectTrigger className="h-[38px] w-full min-w-0 xl:w-40" aria-label={tr("Filter creator", "按创建者筛选", "Filtrar por criador", "Nach Ersteller filtern")}>
          <SelectValue>{creatorLabel}</SelectValue>
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false} align="end" className="min-w-52 max-w-[calc(100vw-2rem)]">
          <SelectItem value={ALL}>{creatorLabel(ALL)}</SelectItem>
          {data?.creators.map((item) => (
            <SelectItem key={item.id} value={item.id}>
              <span className="whitespace-normal break-all">{item.name || tr("Deleted user", "已删除用户", "Usuário excluído", "Gelöschter Nutzer")}</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select
        value={sort}
        onValueChange={(next) => {
          if (next !== "updated" && next !== "created") return;
          setSort(next);
          setOffset(0);
        }}
      >
        <SelectTrigger className="h-[38px] w-auto min-w-0 xl:w-40" aria-label={tr("Sort docs", "排序", "Ordenar documentos", "Dokumente sortieren")}>
          <ArrowDownWideNarrow className="hidden text-muted-foreground sm:block" aria-hidden />
          <SelectValue>{(value) => value === "created" ? tr("Created", "最近创建", "Criado em", "Erstellt") : tr("Updated", "最近更新", "Atualizado em", "Aktualisiert")}</SelectValue>
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false} align="end" className="min-w-44">
          {(["updated", "created"] as const).map((value) => (
            <SelectItem key={value} value={value}>
              {sortLabel(value)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-[976px] space-y-6">
      <PageHeader title={docsTitle} />

      <div className="flex flex-col gap-3 xl:flex-row xl:flex-wrap xl:items-center">
        <div className="flex w-full min-w-0 items-center gap-2 xl:w-auto">
          <SearchInput
            wrapperClassName="sm:w-full xl:w-[260px]"
            placeholder={tr("Search docs", "搜索文档", "Buscar documentos", "Dokumente suchen")}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          {filtered ? (
            <Button
              variant="ghost"
              size="sm"
              className="shrink-0"
              onClick={() => {
                setQuery("");
                setSearch("");
                setVisibility("");
                setCreator("");
                setOffset(0);
              }}
            >
              <X />
              {tr("Clear filters", "清除筛选", "Limpar filtros", "Filter zurücksetzen")}
            </Button>
          ) : null}
        </div>
        {filters}
      </div>

      {error ? <PageLoadError message={tr("Could not load docs", "文档加载失败", "Não foi possível carregar os documentos", "Dokumente konnten nicht geladen werden")} onRetry={() => void reload()} /> : null}

      {!data && !error ? (
        <div aria-busy="true" className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          {[0, 1, 2].map((index) => (
            <div key={index} aria-hidden className="flex h-[62px] items-center gap-3 px-4">
              <Skeleton className="size-[34px]" />
              <div className="space-y-2">
                <Skeleton className="h-3.5 w-48" />
                <Skeleton className="h-3 w-24" />
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {data && !rows.length ? (
        filtered ? (
          <div className="rounded-xl border border-border bg-card px-4 py-10 text-center">
            <p className="text-sm text-muted-foreground">{tr("No matching docs", "没有匹配的文档", "Nenhum documento encontrado", "Keine passenden Dokumente")}</p>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-border bg-card px-6 py-14 text-center">
            <span aria-hidden className="mb-1 flex size-10 items-center justify-center bg-muted text-muted-foreground">
              <WakaDocLineIcon className="size-5" />
            </span>
            <p className="text-sm font-medium text-foreground">{tr("No docs yet", "还没有文档", "Nenhum documento ainda", "Noch keine Dokumente")}</p>
            <p className="max-w-sm text-[13px] text-muted-foreground">
              {tr("Ask Waka in chat to write a doc for your team.", "在聊天中请 Waka 为你的团队写一份文档。", "Peça à Waka no chat para escrever um documento para sua equipe.", "Bitten Sie Waka im Chat, ein Dokument für Ihr Team zu schreiben.")}
            </p>
          </div>
        )
      ) : null}

      {rows.length ? (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <div
            aria-hidden
            className={`hidden h-[42px] items-center gap-4 border-b border-border bg-muted/30 px-4 text-[13px] font-medium text-muted-foreground xl:grid ${GRID}`}
          >
            <span>{tr("Document", "文档", "Documento", "Dokument")}</span>
            <span>{tr("Created by", "创建者", "Criado por", "Erstellt von")}</span>
            <span>{tr("Sharing", "分享状态", "Visibilidade", "Freigabe")}</span>
            <span>{tr("Created", "创建时间", "Criado em", "Erstellt")}</span>
            <span />
          </div>
          <div className="divide-y divide-border">
            {rows.map((doc) => (
              <DocListRow
                key={doc.id}
                doc={doc}
                onOpen={remember}
                onShare={() => setSharing(doc)}
                onManage={(action) => setManaging({ doc, action })}
              />
            ))}
          </div>
        </div>
      ) : null}

      {data && data.total > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[13px] text-muted-foreground tabular-nums">
            {tr(
              `${offset + 1}–${Math.min(offset + rows.length, data.total)} of ${data.total}`,
              `第 ${offset + 1}–${Math.min(offset + rows.length, data.total)} 项，共 ${data.total} 项`, `${offset + 1}–${Math.min(offset + rows.length, data.total)} de ${data.total}`,
              `${offset + 1}–${Math.min(offset + rows.length, data.total)} von ${data.total}`,
            )}
          </p>
          <div className="flex items-center gap-2">
            {offset > 0 ? (
              <Button variant="outline" size="sm" onClick={() => setOffset(Math.max(0, offset - PAGE))}>
                <ChevronLeft />
                {tr("Previous", "上一页", "Anterior", "Zurück")}
              </Button>
            ) : null}
            {typeof data.nextOffset === "number" ? (
              <Button variant="outline" size="sm" onClick={() => setOffset(data.nextOffset as number)}>
                {tr("Next", "下一页", "Próxima", "Weiter")}
                <ChevronRight />
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      {sharing ? (
        <DocShareDialog
          publicOrigin={publicOrigin}
          doc={{ ...sharing, organizationId: orgId }}
          open
          onOpenChange={(open) => {
            if (!open) setSharing(null);
          }}
          onSaved={(next) => {
            setSharing((current) => (current ? { ...current, visibility: next } : null));
            void reload();
          }}
        />
      ) : null}
      {managing ? (
        <DocManageDialog
          doc={{ ...managing.doc, organizationId: orgId }}
          action={managing.action}
          onClose={() => setManaging(null)}
          onSaved={() => {
            toast.success(managing.action === "rename" ? tr("Title saved.", "标题已保存。", "Título salvo.", "Titel gespeichert.") : tr("Doc deleted.", "文档已删除。", "Documento excluído.", "Dokument gelöscht."));
            setManaging(null);
            void reload();
          }}
        />
      ) : null}
    </div>
  );
}

function DocListRow({
  doc,
  onOpen,
  onShare,
  onManage,
}: {
  doc: DocRow;
  onOpen: () => void;
  onShare: () => void;
  onManage: (action: "rename" | "delete") => void;
}) {
  const { locale, tr } = useDocsText();
  const download = useDocDownload(doc.id, doc.title);
  const pdf = useDocDownload(doc.id, doc.title, { version: doc.version?.number, format: "pdf" });
  const shareLabel = tr("Share", "分享", "Compartilhar", "Teilen");

  async function downloadFromMenu(action: () => Promise<string | null>) {
    const failure = await action();
    if (failure) toast.error(tr("Download failed", "下载失败", "Falha ao baixar", "Download fehlgeschlagen"), { description: failure });
  }

  return (
    <article
      className={`grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 px-4 py-3 transition-colors hover:bg-row-hover xl:min-h-[62px] xl:items-center xl:gap-4 dark:hover:bg-white/[0.03] ${GRID}`}
    >
      <a
        href={docReaderPath(doc.id)}
        onClick={onOpen}
        className="group col-start-1 row-start-1 flex min-w-0 items-center gap-3 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <span aria-hidden className="flex size-[34px] shrink-0 items-center justify-center bg-muted text-muted-foreground">
          <WakaDocLineIcon className="size-4" />
        </span>
        <div className="min-w-0">
          <h2 className="truncate text-sm font-medium text-foreground group-hover:underline group-hover:underline-offset-2">{doc.title}</h2>
          {doc.version ? (
            <p className="truncate text-[13px] text-muted-foreground tabular-nums">
              v{doc.version.number} · {tr("Updated", "更新于", "Atualizado em", "Aktualisiert")} {formatDocDate(doc.version.createdAt, locale)}
            </p>
          ) : null}
        </div>
      </a>

      <div className="col-span-2 row-start-2 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1.5 pl-[46px] xl:contents">
        <DocCreator id={doc.createdByUserId} name={doc.creatorName} />
        <DocVisibility visibility={doc.visibility} />
        <span className="basis-full text-[13px] whitespace-nowrap text-foreground/80 tabular-nums xl:basis-auto">
          <span className="text-muted-foreground xl:hidden">{tr("Created ", "创建于 ", "Criado em ", "Erstellt ")}</span>
          <time dateTime={doc.createdAt} title={localTimeZone()}>
            {formatDocTime(doc.createdAt, locale)}
          </time>
        </span>
      </div>

      <div className="col-start-2 row-start-1 flex items-center justify-end gap-0.5 xl:col-start-5">
        {doc.canManage ? (
          <Tooltip>
            <TooltipTrigger render={<Button variant="ghost" size="icon-sm" aria-label={shareLabel} onClick={onShare} />}>
              <Share2 />
            </TooltipTrigger>
            <TooltipContent>{shareLabel}</TooltipContent>
          </Tooltip>
        ) : null}
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`${tr("More actions", "更多操作", "Mais ações", "Weitere Aktionen")} ${doc.title}`} />}>
            <MoreHorizontal />
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem
              disabled={download.busy}
              onClick={() => void downloadFromMenu(download.download)}
            >
              <Download />
              {tr("Download HTML", "下载 HTML", "Baixar HTML", "HTML herunterladen")}
            </DropdownMenuItem>
            <DropdownMenuItem disabled={pdf.busy} onClick={() => void downloadFromMenu(pdf.download)}>
              <FileDown />
              {pdf.label}
            </DropdownMenuItem>
            {doc.canManage ? (
              <>
                <DropdownMenuItem onClick={() => onManage("rename")}>
                  <Pencil />
                  {tr("Rename doc", "修改标题", "Renomear documento", "Dokument umbenennen")}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={() => onManage("delete")}>
                  <Trash2 />
                  {tr("Delete doc", "删除文档", "Excluir documento", "Dokument löschen")}
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </article>
  );
}
