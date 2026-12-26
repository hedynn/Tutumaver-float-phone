"use client";

import { useMemo, useState, useRef, useEffect } from "react";
import { Check, LayoutGrid, LibraryBig, List, Search, Trash2, X } from "lucide-react";
import { loadBooks, addBook, deleteBook, saveChapters, loadProgress, saveRawFile } from "@/lib/reading-storage";
import { decodeTxtArrayBuffer, parseTxtContent, parseEpubFile, PDF_PAGES_PER_CHAPTER } from "@/lib/reading-parser";
import { loadReadingInteractionConfig } from "@/lib/reading-storage";
import type { Book, BookChapter } from "@/lib/reading-types";
import type { ReadingAppearance } from "@/lib/reading-appearance";
import { ReadingIcon } from "./reading-icons";
import { ReadingAppearanceDialog } from "./reading-appearance-dialog";
import { ReadingInteractionDialog } from "./reading-interaction-dialog";
import { kvGet, kvSet, kvRemove } from "@/lib/kv-db";

type Props = {
    onOpenBook: (book: Book) => void;
    onClose: () => void;
    appearance: ReadingAppearance;
    backgroundUrl: string | null;
    onSaveAppearance: (
        appearance: ReadingAppearance,
        options: { backgroundFile: File | null; clearBackground: boolean; customFontFile: File | null; clearCustomFont: boolean }
    ) => Promise<void>;
};

const IMPORT_DIAG_KEY = "reading-import-diagnostic-v1";

type ImportDiagnostic = {
    status: "running" | "failed";
    stage: string;
    fileName: string;
    fileSize: number;
    format?: Book["format"];
    detail?: string;
    updatedAt: string;
};

function buildImportError(stage: string, err: unknown, format?: Book["format"]): { summary: string; detail?: string } {
    const detail = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    const lower = detail.toLowerCase();

    if (lower.includes("notfounderror") || lower.includes("object store")) {
        return {
            summary: `导入失败，阶段：${stage}。本地阅读数据库结构异常，刷新页面后重试即可自动修复。`,
            detail,
        };
    }

    if (lower.includes("quotaexceeded")) {
        return {
            summary: `导入失败，阶段：${stage}。当前浏览器可用存储空间不足，原始文件没能保存成功。`,
            detail,
        };
    }

    if (lower.includes("database") || lower.includes("indexeddb") || lower.includes("idbdatabase")) {
        return {
            summary: `导入失败，阶段：${stage}。浏览器本地数据库写入失败。`,
            detail,
        };
    }

    if (lower.includes("out of memory") || lower.includes("memory") || lower.includes("allocation") || lower.includes("unable to allocate")) {
        return {
            summary: `导入失败，阶段：${stage}。当前手机内存不足，这份${format === "pdf" ? " PDF " : ""}文件对浏览器来说太大了。`,
            detail,
        };
    }

    if (lower.includes("abort") || lower.includes("interrupted")) {
        return {
            summary: `导入失败，阶段：${stage}。浏览器中断了这次文件处理，手机上常见于切后台、内存紧张或系统回收。`,
            detail,
        };
    }

    if (lower.includes("failed to load pdf.js") || lower.includes("pdf")) {
        return {
            summary: `导入失败，阶段：${stage}。PDF 引擎没能完成这份文件的读取。`,
            detail,
        };
    }

    return {
        summary: `导入失败，阶段：${stage}。`,
        detail,
    };
}

export function ReadingShelf({ onOpenBook, onClose, appearance, backgroundUrl, onSaveAppearance }: Props) {
    const [books, setBooks] = useState<Book[]>([]);
    const [progressMap, setProgressMap] = useState<Record<string, {
        chapterIndex: number;
        total: number;
        hasProgress: boolean;
        fraction?: number;
        current?: number;
        pageTotal?: number;
        scope?: "book" | "chapter";
    }>>({});
    const [importing, setImporting] = useState(false);
    const [importStatus, setImportStatus] = useState<string | null>(null);
    const [importError, setImportError] = useState<{ summary: string; detail?: string } | null>(null);
    const [listView, setListView] = useState(false);
    const [search, setSearch] = useState("");
    const [showAppearanceDialog, setShowAppearanceDialog] = useState(false);
    const [showInteractionDialog, setShowInteractionDialog] = useState(false);
    const fileRef = useRef<HTMLInputElement>(null);

    const persistImportDiagnostic = (payload: ImportDiagnostic | null) => {
        if (typeof window === "undefined") return;
        if (!payload) {
            kvRemove(IMPORT_DIAG_KEY);
            return;
        }
        kvSet(IMPORT_DIAG_KEY, JSON.stringify(payload));
    };

    useEffect(() => {
        const allBooks = loadBooks();
        setBooks(allBooks);
        (async () => {
            const map: typeof progressMap = {};
            for (const b of allBooks) {
                const p = await loadProgress(b.id);
                map[b.id] = {
                    chapterIndex: p?.chapterIndex ?? 0,
                    total: b.totalChapters,
                    hasProgress: !!p,
                    fraction: p?.progressFraction,
                    current: p?.progressCurrent,
                    pageTotal: p?.progressTotal,
                    scope: p?.progressScope,
                };
            }
            setProgressMap(map);
        })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        if (typeof window === "undefined") return;
        try {
            const raw = kvGet(IMPORT_DIAG_KEY);
            if (!raw) return;
            const saved = JSON.parse(raw) as ImportDiagnostic;
            if (!saved?.stage || !saved?.updatedAt) return;

            const timeLabel = new Date(saved.updatedAt).toLocaleString();
            const sizeLabel = saved.fileSize > 0 ? `，文件大小约 ${(saved.fileSize / 1024 / 1024).toFixed(1)} MB` : "";
            const summary = saved.status === "running"
                ? `上次导入在「${saved.stage}」阶段中断了。文件：${saved.fileName}${sizeLabel}。时间：${timeLabel}。`
                : `上次导入在「${saved.stage}」阶段失败。文件：${saved.fileName}${sizeLabel}。时间：${timeLabel}。`;
            setImportError({ summary, detail: saved.detail });
        } catch {
            // Ignore broken diagnostics.
        }
    }, []);

    // Dismiss must also clear the persisted diagnostic — it's reloaded on every
    // mount, which is what made the old inline banner impossible to get rid of.
    const dismissImportError = () => {
        setImportError(null);
        persistImportDiagnostic(null);
    };

    // Keep nearby books distinct, including duplicate titles, even while filtering.
    const covers = useMemo(() => {
        const result = new Map<string, number>();
        const coverCount = 5;
        const recent: number[] = [];
        for (const book of books) {
            let design = Array.from(book.id).reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) % coverCount, 0);
            while (recent.includes(design)) design = (design + 1) % coverCount;
            result.set(book.id, design);
            recent.push(design);
            if (recent.length >= coverCount) recent.shift();
        }
        return result;
    }, [books]);

    const query = search.trim().toLowerCase();
    const filteredBooks = query
        ? books.filter(b => b.title.toLowerCase().includes(query) || b.author?.toLowerCase().includes(query))
        : books;

    const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.currentTarget.files ?? []);
        e.currentTarget.value = "";
        if (!files.length || importing) return;
        setImporting(true);
        setImportError(null);
        const failures: string[] = [];
        try {
            // Release each parser's working buffers before opening another large book.
            for (const [index, file] of files.entries()) {
                const prefix = files.length > 1 ? `${index + 1}/${files.length} · ${file.name} · ` : "";
                try {
                    await importBook(file, status => setImportStatus(prefix + status));
                } catch (error) {
                    failures.push(`${file.name} — ${error instanceof Error ? error.message : String(error)}`);
                }
            }
            if (failures.length) {
                setImportError({
                    summary: `已导入 ${files.length - failures.length} 本，${failures.length} 个文件导入失败。`,
                    detail: failures.join("\n"),
                });
            }
        } finally {
            setImporting(false);
            setImportStatus(null);
        }
    };

    const importBook = async (file: File, report: (status: string) => void) => {
        report("正在准备导入…");
        let importStage = "准备导入";
        const ext = file.name.split(".").pop()?.toLowerCase();
        const detectedFormat = ext === "pdf" || ext === "epub" || ext === "docx" || ext === "doc" ? ext : "txt";
        persistImportDiagnostic({
            status: "running",
            stage: importStage,
            fileName: file.name,
            fileSize: file.size,
            format: detectedFormat,
            updatedAt: new Date().toISOString(),
        });

        try {
            let parsed;
            let format: Book["format"];
            let rawFile: Blob | null = null;

            if (ext === "txt") {
                importStage = "读取 TXT 文件";
                report("正在读取 TXT 文件…");
                persistImportDiagnostic({
                    status: "running",
                    stage: importStage,
                    fileName: file.name,
                    fileSize: file.size,
                    format: "txt",
                    updatedAt: new Date().toISOString(),
                });
                const readingConfig = loadReadingInteractionConfig();
                const { text } = decodeTxtArrayBuffer(await file.arrayBuffer(), readingConfig.txtEncoding);
                parsed = parseTxtContent(text, file.name, readingConfig.paragraphMode);
                format = "txt";
            } else if (ext === "docx" || ext === "doc") {
                importStage = "解析 Word 正文";
                report("正在解析 Word 正文…");
                const text = ext === "docx"
                    ? await (await import("@/lib/document-file-reader")).docxText(file)
                    : (await import("@/lib/legacy-word-document")).readLegacyWordDocument(await file.arrayBuffer());
                if (!text.trim()) throw new Error("Word 文档没有可读取的正文文字");
                parsed = parseTxtContent(text, file.name, "line");
                format = ext;
            } else if (ext === "epub") {
                importStage = "读取 EPUB 文件";
                report("正在读取 EPUB 文件…");
                persistImportDiagnostic({
                    status: "running",
                    stage: importStage,
                    fileName: file.name,
                    fileSize: file.size,
                    format: "epub",
                    updatedAt: new Date().toISOString(),
                });
                const buffer = await file.arrayBuffer();
                importStage = "解析 EPUB 内容";
                report("正在解析 EPUB 内容…");
                persistImportDiagnostic({
                    status: "running",
                    stage: importStage,
                    fileName: file.name,
                    fileSize: file.size,
                    format: "epub",
                    updatedAt: new Date().toISOString(),
                });
                parsed = await parseEpubFile(buffer, file.name);
                format = "epub";
            } else if (ext === "pdf") {
                rawFile = file;
                importStage = "创建 PDF 导入记录";
                report("正在创建 PDF 导入记录…");
                persistImportDiagnostic({
                    status: "running",
                    stage: importStage,
                    fileName: file.name,
                    fileSize: file.size,
                    format: "pdf",
                    updatedAt: new Date().toISOString(),
                });
                parsed = {
                    title: file.name.replace(/\.[^.]+$/, "") || "未命名",
                    chapters: [{ title: `第1-${PDF_PAGES_PER_CHAPTER}页`, paragraphs: [] }],
                    totalPages: 0,
                };
                format = "pdf";
            } else {
                throw new Error("仅支持 TXT、EPUB、PDF、DOCX 和 DOC 文件");
            }

            const bookId = `book_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            const book: Book = {
                id: bookId,
                title: parsed.title,
                author: parsed.author,
                format,
                totalChapters: parsed.chapters.length,
                createdAt: new Date().toISOString(),
            };

            const chapters: BookChapter[] = parsed.chapters.map((ch, i) => {
                if (format === "pdf") {
                    const pageStart = i * PDF_PAGES_PER_CHAPTER + 1;
                    const totalPages = "totalPages" in parsed ? (parsed as { totalPages: number }).totalPages : pageStart + PDF_PAGES_PER_CHAPTER - 1;
                    const pageEnd = Math.min(pageStart + PDF_PAGES_PER_CHAPTER - 1, totalPages);
                    return {
                        id: `${bookId}_ch${i}`,
                        bookId,
                        index: i,
                        title: ch.title,
                        paragraphs: [],
                        pageStart,
                        pageEnd,
                    };
                }
                return { id: `${bookId}_ch${i}`, bookId, index: i, title: ch.title, paragraphs: ch.paragraphs };
            });

            importStage = "写入书架数据";
            report("正在写入书架数据…");
            persistImportDiagnostic({
                status: "running",
                stage: importStage,
                fileName: file.name,
                fileSize: file.size,
                format,
                updatedAt: new Date().toISOString(),
            });
            try {
                await saveChapters(bookId, chapters);
                if (rawFile) {
                    importStage = format === "pdf" ? "保存原始 PDF 文件" : "保存原始文件";
                    report(`正在${importStage}…`);
                    persistImportDiagnostic({
                        status: "running",
                        stage: importStage,
                        fileName: file.name,
                        fileSize: file.size,
                        format,
                        updatedAt: new Date().toISOString(),
                    });
                    await saveRawFile(bookId, rawFile);
                }
                importStage = "写入书架数据";
                await addBook(book);
            } catch (error) {
                await deleteBook(bookId).catch(() => {});
                throw error;
            }
            setBooks(loadBooks());
            setSearch("");
            setProgressMap(prev => ({ ...prev, [bookId]: { chapterIndex: 0, total: chapters.length, hasProgress: false } }));
            persistImportDiagnostic(null);
        } catch (err) {
            console.error("[Reading] Import failed:", err);
            const format = detectedFormat;
            const built = buildImportError(importStage, err, format);
            persistImportDiagnostic({
                status: "failed",
                stage: importStage,
                fileName: file.name,
                fileSize: file.size,
                format,
                detail: built.detail || built.summary,
                updatedAt: new Date().toISOString(),
            });
            throw new Error([built.summary, built.detail].filter(Boolean).join(" "));
        }
    };

    const [selection, setSelection] = useState<Set<string> | null>(null);
    const [deleting, setDeleting] = useState(false);
    const press = useRef<{ timer: number; x: number; y: number } | null>(null);
    const held = useRef(false);
    const cancelPress = () => {
        if (press.current) window.clearTimeout(press.current.timer);
        press.current = null;
    };
    useEffect(() => cancelPress, []);

    const startPress = (event: React.PointerEvent, id: string) => {
        cancelPress();
        held.current = false;
        if (selection || importing || deleting || !event.isPrimary || event.button !== 0) return;
        press.current = {
            x: event.clientX, y: event.clientY,
            timer: window.setTimeout(() => {
                held.current = true;
                setSelection(new Set([id]));
            }, 480),
        };
    };

    const handleBookClick = (book: Book) => {
        if (deleting) return;
        if (!selection) return onOpenBook(book);
        if (held.current) {
            held.current = false;
            return;
        }
        const next = new Set(selection);
        if (next.has(book.id)) next.delete(book.id);
        else next.add(book.id);
        setSelection(next);
    };

    const handleDelete = async (ids: string[]) => {
        if (deleting || !ids.length || !confirm(`确定删除这 ${ids.length} 本书及其阅读进度和批注吗？`)) return;
        setDeleting(true);
        try {
            for (const id of ids) await deleteBook(id);
            setSelection(null);
        } catch {
            const remaining = loadBooks().filter(book => ids.includes(book.id));
            if (selection) setSelection(new Set(remaining.map(book => book.id)));
            alert("删除未完成，请检查书架后重试。");
        } finally {
            setBooks(loadBooks());
            setDeleting(false);
        }
    };

    const openImporter = () => fileRef.current?.click();

    return (
        <div className="reading-app-surface reading-library absolute inset-0 z-[100] flex flex-col">
            <header className="reading-shelf-appbar">
                {selection ? (
                    <div className="reading-selection-bar">
                        <button disabled={deleting} onClick={() => setSelection(null)}>取消</button>
                        <span aria-live="polite">已选 {selection.size} 本</span>
                        <button disabled={deleting} onClick={() => setSelection(new Set(
                            selection.size === filteredBooks.length ? [] : filteredBooks.map(book => book.id)
                        ))}>{selection.size === filteredBooks.length ? "取消全选" : "全选"}</button>
                        <button disabled={deleting || !selection.size} onClick={() => handleDelete([...selection])}>删除</button>
                    </div>
                ) : (
                    <>
                        <button type="button" onClick={onClose} aria-label="返回">
                            <ReadingIcon name="back" size={22} strokeWidth={2} />
                        </button>
                        <div className="reading-shelf-actions">
                            <button type="button" onClick={() => setShowInteractionDialog(true)} aria-label="阅读设置">
                                <ReadingIcon name="gear" size={21} strokeWidth={1.65} />
                            </button>
                            <button type="button" onClick={() => setShowAppearanceDialog(true)} aria-label="阅读外观">
                                <ReadingIcon name="palette" size={21} strokeWidth={1.65} />
                            </button>
                            <button type="button" onClick={openImporter} disabled={importing} aria-label="导入图书">
                                <ReadingIcon name="plus" size={22} strokeWidth={1.75} />
                            </button>
                        </div>
                        <input ref={fileRef} type="file" multiple accept=".txt,.epub,.pdf,.docx,.doc" onChange={handleFileUpload} hidden disabled={importing} />
                    </>
                )}
            </header>

            <div className="reading-shelf-body">
                <div className="reading-shelf-heading">
                    <h1>书库</h1>
                    {books.length > 0 && (
                        <button type="button" aria-label={listView ? "切换为网格" : "切换为列表"} onClick={() => setListView(!listView)}>
                            {listView ? <LayoutGrid size={20} /> : <List size={22} />}
                        </button>
                    )}
                </div>
                <div className="reading-search-bar">
                    <ReadingIcon name="search" size={16} strokeWidth={1.75} />
                    <input
                        value={search} disabled={!!selection}
                        onChange={e => setSearch(e.target.value)}
                        placeholder="搜索书名或作者"
                        aria-label="搜索书名或作者"
                        className="reading-search-input"
                    />
                    {search && !selection && <button type="button" aria-label="清空搜索" onClick={() => setSearch("")}><X size={16} /></button>}
                </div>

                {importing && (
                    <div className="text-center break-all ts-13 py-2" style={{ color: "var(--library-text)" }}>
                        {importStatus ? `导入中：${importStatus}` : "导入中..."}
                    </div>
                )}
                {importError && (
                    <div className="modal-overlay" data-ui="modal" onClick={dismissImportError}>
                        <div className="reading-import-error-card reading-import-error-dialog" onClick={(e) => e.stopPropagation()}>
                            <button type="button" className="reading-import-error-close" onClick={dismissImportError} aria-label="关闭">✕</button>
                            <div className="reading-import-error-kicker">IMPORT ERROR</div>
                            <div className="ts-13 font-medium" style={{ color: "var(--library-text)" }}>导入结果</div>
                            <div className="ts-12 mt-1" style={{ color: "var(--library-secondary)" }}>{importError.summary}</div>
                            {importError.detail && (
                                <div className="ts-11 mt-2 break-all whitespace-pre-wrap reading-import-error-detail">{importError.detail}</div>
                            )}
                            <button type="button" className="reading-import-error-ok" onClick={dismissImportError}>知道了</button>
                        </div>
                    </div>
                )}

                {filteredBooks.length === 0 ? (
                    <div className="reading-shelf-empty">
                        {books.length === 0 ? (
                            <>
                                <LibraryBig size={60} strokeWidth={1.5} color="var(--library-secondary)" aria-hidden="true" />
                                <h2>书库中还没有图书</h2>
                                <p>可多选 EPUB、PDF、TXT 和 Word（DOCX、DOC）</p>
                            </>
                        ) : (
                            <>
                                <Search size={36} aria-hidden="true" />
                                <h2>没有匹配的图书</h2>
                                <p>试试其他书名或作者</p>
                            </>
                        )}
                    </div>
                ) : (
                    <div className="reading-book-list" data-view={listView ? "list" : "grid"}>
                        {filteredBooks.map(book => {
                            const prog = progressMap[book.id];
                            const fallbackFraction = prog?.hasProgress && prog.total > 0
                                ? Math.min(1, Math.max(0, (prog.chapterIndex + 1) / prog.total))
                                : 0;
                            const progressFraction = prog?.hasProgress
                                ? Math.min(1, Math.max(0, prog.fraction ?? fallbackFraction))
                                : 0;
                            const progressPct = Math.round(progressFraction * 100);
                            const progressMeta = !prog?.hasProgress
                                ? null
                                : prog.scope === "book" && prog.current && prog.pageTotal
                                    ? `${prog.current}/${prog.pageTotal}`
                                    : prog.current && prog.pageTotal
                                        ? `第${Math.max(1, prog.chapterIndex + 1)}章 · ${prog.current}/${prog.pageTotal}`
                                        : `第${Math.max(1, prog.chapterIndex + 1)}/${Math.max(1, prog.total)}章`;
                            const cover = covers.get(book.id);
                            return (
                                <div key={book.id} data-list-item={book.id} className="reading-list-item">
                                    <button type="button" className="reading-book-open"
                                        aria-pressed={selection?.has(book.id)}
                                        onPointerDown={e => startPress(e, book.id)}
                                        onPointerMove={e => {
                                            const start = press.current;
                                            if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) cancelPress();
                                        }}
                                        onPointerUp={cancelPress} onPointerCancel={cancelPress} onPointerLeave={cancelPress}
                                        onContextMenu={e => e.preventDefault()}
                                        onClick={() => handleBookClick(book)}
                                    >
                                        {selection && <span className="reading-selection-mark" aria-hidden="true">
                                            {selection.has(book.id) && <Check size={15} strokeWidth={3} />}
                                        </span>}
                                        <span className="reading-list-cover" data-cover={cover} aria-hidden="true">
                                            <svg viewBox="0 0 120 78" fill="none" aria-hidden="true">
                                                {cover === 0 && <><circle cx="81" cy="22" r="15" fill="#ffce91"/><path d="M0 50 40 20 88 78H0" fill="#62949e"/><path d="M0 65 90 32 120 44V78H0" fill="#103948"/></>}
                                                {cover === 1 && <g stroke="#fde8c1" strokeWidth="2">{[0,1,2,3,4,5].map(i => <path key={i} d="M18 80V46a42 42 0 0 1 84 0v34" transform={`translate(${i*6} ${i*6}) scale(${1-i*.1} 1)`}/>)}</g>}
                                                {cover === 2 && <><circle cx="60" cy="42" r="33" fill="#ed915e"/><path d="M0 43Q27 25 59 43T120 43V78H0" fill="#476b81"/><path d="M0 59Q40 75 80 55T130 54V78H0" fill="#20394e"/></>}
                                                {cover === 3 && <><path d="M0 78 52 6 104 78" fill="#c64838"/><path d="M48 78 93 25 138 78" fill="#254466"/><circle cx="85" cy="12" r="10" fill="#f2ad40"/></>}
                                                {cover === 4 && <g stroke="#bad6ed" strokeWidth="1.3">{Array.from({length:11},(_,i)=><path key={i} transform={`translate(0 ${i*5})`} d="M0 5Q30 40 60 14T120 12"/>)}</g>}
                                            </svg>
                                            <span>{book.title}</span>
                                            <small>{book.author}</small>
                                        </span>
                                        <span className="reading-list-info">
                                            <strong>{book.title}</strong>
                                            {book.author && <span>{book.author}</span>}
                                            {listView && <span>{book.format.toUpperCase()} · {book.totalChapters} 章</span>}
                                            <span>{prog?.hasProgress ? `${progressPct}%` : "未读"}{listView && progressMeta && ` · ${progressMeta}`}</span>
                                        </span>
                                    </button>
                                    {!selection && <button type="button" disabled={deleting || importing} className="reading-list-delete" aria-label={`删除《${book.title}》`} onClick={() => handleDelete([book.id])}>
                                        <Trash2 size={15} />
                                    </button>}
                                </div>
                            );
                        })}
                    </div>
                )}

                {filteredBooks.length > 0 && <div className="reading-shelf-footer">共 {filteredBooks.length} 本图书</div>}
            </div>

            {showAppearanceDialog && (
                <ReadingAppearanceDialog
                    appearance={appearance}
                    backgroundUrl={backgroundUrl}
                    onClose={() => setShowAppearanceDialog(false)}
                    onSave={onSaveAppearance}
                />
            )}

            {showInteractionDialog && (
                <ReadingInteractionDialog onClose={() => setShowInteractionDialog(false)} />
            )}
        </div>
    );
}
