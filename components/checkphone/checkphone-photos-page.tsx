"use client";

import { usePhoneHistory } from "./checkphone-history";
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { useCheckPhoneRefresh } from "@/lib/checkphone-refresh-tracker";
import { ChevronLeft, Images, LibraryBig, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import { CheckPhoneBilingualText } from "@/components/checkphone/checkphone-bilingual-text";
import { CheckPhoneDebugErrorCard } from "@/components/checkphone/checkphone-debug-error-card";
import { ConfirmDialog } from "@/components/ui";
import type { Character } from "@/lib/character-types";
import type {
  CheckPhonePhotoAlbum,
  CheckPhonePhotoItem,
  CheckPhonePhotosPayload,
  CheckPhoneSnapshot,
} from "@/lib/checkphone-config";
import { generateCheckPhonePhotos } from "@/lib/checkphone-engine";
import { clearPhoneSnapshot, loadPhoneSnapshot, savePhoneSnapshot } from "@/lib/checkphone-storage";
import { checkPhoneHistoricalDisplayDay, checkPhoneRecordDate, sortCheckPhoneRecords } from "@/lib/checkphone-record-date";

type CheckPhonePhotosPageProps = {
  character: Character;
  onBack: () => void;
};

function getToneClass(tone: CheckPhonePhotoItem["tone"]): string {
  return `cp-photo-thumb--${tone}`;
}

function PhotoPreviewIcon({ icon, large = false }: { icon: string; large?: boolean }) {
  return (
    <div className={`cp-photo-preview-icon ${large ? "cp-photo-preview-icon--large" : ""}`} aria-hidden="true">
      {icon}
    </div>
  );
}

export function CheckPhonePhotosPage({ character, onBack }: CheckPhonePhotosPageProps) {
  const [snapshot, setSnapshot] = useState<CheckPhoneSnapshot<CheckPhonePhotosPayload> | null>(null);
  const [selectedAlbumId, setSelectedAlbumId] = useState<string | null>(null);
  const [selectedPhotoId, setSelectedPhotoId] = useState<string | null>(null);
  const [homeSection, setHomeSection] = useState<"featured" | "albums" | "recent">("recent");
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useCheckPhoneRefresh(character.id, "photos", setSnapshot);
  const [error, setError] = useState<string | null>(null);
  const [debugRawOutput, setDebugRawOutput] = useState<string | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const historyTools = usePhoneHistory(snapshot, setSnapshot, loading);
  const photoSwipe = useRef<{
    pointerId: number; x: number; y: number; startedAt: number;
    photoId: string; owner: typeof snapshot; horizontal: boolean;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    setError(null);
    setDebugRawOutput(null);
    setSnapshot(null);
    setSelectedAlbumId(null);
    setSelectedPhotoId(null);
    setHomeSection("recent");
    (async () => {
      const cached = await loadPhoneSnapshot<CheckPhonePhotosPayload>(character.id, "photos");
      if (cancelled) return;
      setSnapshot(cached);
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [character.id]);

  async function handleRefresh() {
    if (loading) return;
    if (!setLoading(true)) return;
    setError(null);
    setDebugRawOutput(null);
    const {
      payload,
      summary,
      error: nextError,
      debugRawOutput: nextDebugRawOutput,
    } = await generateCheckPhonePhotos(
      character.id,
      snapshot?.payload ?? null,
      snapshot?.updatedAt,
    );
    if (payload) {
      const now = new Date().toISOString();
      const nextSnapshot: CheckPhoneSnapshot<CheckPhonePhotosPayload> = {
        id: `${character.id}:photos`,
        characterId: character.id,
        appId: "photos",
        generatedAt: snapshot?.generatedAt ?? now,
        updatedAt: now,
        summary,
        payload,
      };
      await savePhoneSnapshot(nextSnapshot);
      setSnapshot(nextSnapshot);
      setSelectedAlbumId(null);
      setSelectedPhotoId(null);
      setHomeSection("recent");
    }
    setError(nextError ?? null);
    setDebugRawOutput(nextDebugRawOutput ?? null);
    setLoading(false);
    setLoaded(true);
  }

  async function handleClear() {
    if (loading) return;
    await clearPhoneSnapshot(character.id, "photos");
    setSnapshot(null);
    setSelectedAlbumId(null);
    setSelectedPhotoId(null);
    setHomeSection("recent");
    setError(null);
    setDebugRawOutput(null);
    setLoaded(true);
    setConfirmClearOpen(false);
  }

  const payload = snapshot?.payload ?? null;
  const albums = payload?.albums ?? [];
  const photos = payload?.photos ?? [];
  const referenceIso = snapshot?.updatedAt ?? snapshot?.generatedAt;
  const photoDates = useMemo(
    () => new Map((payload?.photos ?? []).map(photo => [photo.id, checkPhoneRecordDate(checkPhoneHistoricalDisplayDay(photo,photo.shotAtLabel) || photo.shotAtLabel, referenceIso)])),
    [payload?.photos, referenceIso],
  );
  const recentPhotos = useMemo(
    () => sortCheckPhoneRecords(payload?.photos ?? [], photo => photoDates.get(photo.id)?.order ?? null),
    [payload?.photos, photoDates],
  );
  const featuredPhoto = useMemo(
    () => photos.find((photo) => photo.id === payload?.featuredPhotoId) ?? photos[0] ?? null,
    [photos, payload?.featuredPhotoId],
  );
  const selectedAlbum = useMemo<CheckPhonePhotoAlbum | null>(
    () => albums.find((album) => album.id === selectedAlbumId) ?? null,
    [albums, selectedAlbumId],
  );
  const selectedPhoto = useMemo<CheckPhonePhotoItem | null>(
    () => photos.find((photo) => photo.id === selectedPhotoId) ?? null,
    [photos, selectedPhotoId],
  );
  const albumPhotos = useMemo(
    () => (selectedAlbum ? recentPhotos.filter((photo) => photo.albumId === selectedAlbum.id) : []),
    [recentPhotos, selectedAlbum],
  );
  const highlightedPhotos = photos.filter((photo) => photo.id !== featuredPhoto?.id).slice(0, 3);
  const featuredVisiblePhotos = featuredPhoto
    ? [featuredPhoto, ...highlightedPhotos.slice(1)]
    : [];
  // Navigate the same collection and order shown by the entry grid.
  const browsingPhotos = selectedAlbum ? albumPhotos
    : homeSection === "featured" ? featuredVisiblePhotos : recentPhotos;

  function startPhotoSwipe(event: PointerEvent<HTMLDivElement>) {
    photoSwipe.current = null;
    if (!event.isPrimary || event.pointerType !== "touch" || !selectedPhoto || browsingPhotos.length < 2) return;
    photoSwipe.current = {
      pointerId: event.pointerId, x: event.clientX, y: event.clientY, startedAt: event.timeStamp,
      photoId: selectedPhoto.id, owner: snapshot, horizontal: false,
    };
  }

  function movePhotoSwipe(event: PointerEvent<HTMLDivElement>) {
    const gesture = photoSwipe.current;
    if (!gesture || gesture.pointerId !== event.pointerId || gesture.horizontal) return;
    const dx = Math.abs(event.clientX - gesture.x);
    const dy = Math.abs(event.clientY - gesture.y);
    if (Math.hypot(dx, dy) <= 9) return;
    // Match the existing history long-press threshold; vertical scrolling and
    // a completed long press must never be interpreted as photo navigation.
    if (event.timeStamp - gesture.startedAt >= 500 || dx < dy * 1.5) {
      photoSwipe.current = null;
      return;
    }
    gesture.horizontal = true;
  }

  function finishPhotoSwipe(event: PointerEvent<HTMLDivElement>) {
    const gesture = photoSwipe.current;
    photoSwipe.current = null;
    if (!gesture || gesture.pointerId !== event.pointerId || !gesture.horizontal ||
      gesture.owner !== snapshot || gesture.photoId !== selectedPhoto?.id) return;
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (Math.abs(dx) < 44 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const index = browsingPhotos.findIndex(photo => photo.id === gesture.photoId);
    const adjacent = index < 0 ? undefined : browsingPhotos[index + (dx < 0 ? 1 : -1)];
    if (adjacent) setSelectedPhotoId(adjacent.id);
  }

  const backAction = selectedPhoto
    ? () => setSelectedPhotoId(null)
    : selectedAlbum
      ? () => setSelectedAlbumId(null)
      : onBack;

  const subtitle = selectedPhoto
    ? selectedPhoto.locationLabel
    : selectedAlbum
      ? selectedAlbum.title
      : payload?.headerSubtitle || "相册与回忆";

  return (
    <div className="cp-photos-module">
      <header className="cp-browser-appbar cp-browser-appbar--unified">
        <div className="cp-browser-unified-compact">
          <div className="cp-unified-header-left">
            <button type="button" className="cp-unified-btn" onClick={backAction} aria-label="返回">
              <ChevronLeft size={20} strokeWidth={2.5} />
            </button>
          </div>

          <div className="cp-unified-title-stack">
            <div className="cp-unified-title-row">
              <span className="cp-unified-title">{payload?.headerTitle || "相册"}</span>
            </div>
            <div className="cp-unified-subtitle">{subtitle}</div>
          </div>

          <div className="cp-unified-header-right">
            <div className="cp-unified-actions">
              <button type="button" className="cp-unified-btn" onClick={handleRefresh} disabled={loading} aria-label="刷新相册">
                <RefreshCw size={16} strokeWidth={2.5} className={loading ? "cp-spin" : ""} />
              </button>
              <button
                type="button"
                className="cp-unified-btn cp-unified-btn--danger"
                onClick={() => setConfirmClearOpen(true)}
                disabled={loading || !snapshot}
                aria-label="清空相册"
              >
                <Trash2 size={16} strokeWidth={2.5} />
              </button>
            </div>
          </div>
        </div>

      </header>

      {loading && (
        <div className="cp-refresh-indicator cp-refresh-indicator--floating" aria-live="polite">
          <span className="cp-refresh-indicator-text">正在刷新相册</span>
          <span className="cp-refresh-indicator-dots" aria-hidden="true">
            <i></i><i></i><i></i>
          </span>
        </div>
      )}

      <div key={selectedPhoto ? `photo:${selectedPhoto.id}` : selectedAlbum ? `album:${selectedAlbum.id}` : "library"} className="cp-photos-body">
        {!loaded && <div className="cp-photos-status">正在同步相册…</div>}

        {loaded && !payload && !loading && (
          <div className="cp-photos-status cp-empty-copy">
            <p>暂无照片内容</p>
            <span className="cp-photos-hint">点刷新同步相簿和最近照片</span>
          </div>
        )}

        {error ? <CheckPhoneDebugErrorCard error={error} debugRawOutput={debugRawOutput} /> : null}

        {payload && !selectedAlbum && !selectedPhoto && (
          <div className="cp-photos-scroll">
            <h1 className="cp-photo-library-title">{homeSection === "albums" ? "相簿" : homeSection === "featured" ? "精选" : "图库"}</h1>
            <p className="cp-photo-library-count">{homeSection === "albums" ? `${albums.length} 个相簿` : `${photos.length} 张照片`}</p>

            {homeSection === "featured" && featuredPhoto && (
              <section className="cp-photo-feature">
                <div {...historyTools.hold("photos", featuredPhoto.id)} className={`cp-photo-feature-frame ${getToneClass(featuredPhoto.tone)}`}>
                  <PhotoPreviewIcon icon={featuredPhoto.previewIcon} large />
                  <div className="cp-photo-feature-caption">
                    <span>{photoDates.get(featuredPhoto.id)?.label ?? featuredPhoto.shotAtLabel}</span>
                    <h3><CheckPhoneBilingualText text={featuredPhoto.title} tone="photos" /></h3>
                  </div>
                  <button type="button" className="cp-photo-open-hit" onClick={() => setSelectedPhotoId(featuredPhoto.id)} aria-label="打开精选照片" />
                </div>
                <div className="cp-photo-feature-footnote">
                  <span>{featuredPhoto.locationLabel}</span>
                  <b>精选记录</b>
                </div>
                {featuredVisiblePhotos.length > 1 ? (
                  <div className="cp-photo-mini-grid">
                    {featuredVisiblePhotos.slice(1).map((photo) => (
                      historyTools.card("photos", photo, <button
                        key={photo.id}
                        data-list-item={photo.id}
                        type="button"
                        className={`cp-photo-mini-card ${getToneClass(photo.tone)}`}
                        aria-label={photo.title}
                        onClick={() => setSelectedPhotoId(photo.id)}
                      >
                        <PhotoPreviewIcon icon={photo.previewIcon} />
                      </button>)
                    ))}
                  </div>
                ) : null}
              </section>
            )}

            {homeSection === "albums" && (
              <section className="cp-photo-albums">
                <div className="cp-photo-album-list">
                  {albums.map((album) => {
                    const cover = photos.find((photo) => photo.id === album.coverPhotoId);
                    return (
                      historyTools.card("albums", album, <button key={album.id} type="button" data-list-item={album.id} className="cp-photo-album-card" onClick={() => setSelectedAlbumId(album.id)}>
                        <div className={`cp-photo-album-cover ${cover ? getToneClass(cover.tone) : "cp-photo-thumb--mist"}`}>
                          {cover ? <PhotoPreviewIcon icon={cover.previewIcon} /> : null}
                        </div>
                        <div className="cp-photo-album-meta">
                          <div className="cp-photo-album-facts">
                            <span>{checkPhoneRecordDate(album.updatedLabel, referenceIso).label}</span>
                            <span>共{album.count}</span>
                          </div>
                          <h4><CheckPhoneBilingualText text={album.title} tone="photos" /></h4>
                          <p><CheckPhoneBilingualText text={album.moodLabel} tone="photos" /></p>
                        </div>
                      </button>)
                    );
                  })}
                </div>
              </section>
            )}

            {homeSection === "recent" && (
              <section className="cp-photo-grid-wrap">
                <div className="cp-photo-grid cp-photo-library-grid">
                  {recentPhotos.map((photo) => (
                    historyTools.card("photos", photo, <button
                      key={photo.id}
                      data-list-item={photo.id}
                      type="button"
                      className={`cp-photo-grid-item ${getToneClass(photo.tone)}`}
                      aria-label={photo.title}
                      onClick={() => setSelectedPhotoId(photo.id)}
                    >
                      <PhotoPreviewIcon icon={photo.previewIcon} />
                    </button>)
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {payload && selectedAlbum && !selectedPhoto && (
          <div className="cp-photos-scroll">
            <section className="cp-photo-album-hero">
              <div className="cp-photo-section-title">相簿详情</div>
              <h3><CheckPhoneBilingualText text={selectedAlbum.title} tone="photos" /></h3>
              <p><CheckPhoneBilingualText text={selectedAlbum.moodLabel} tone="photos" /></p>
              <div className="cp-photo-overview-metrics cp-photo-overview-metrics--compact">
                <span>{selectedAlbum.count} 张照片</span>
                <span>{checkPhoneRecordDate(selectedAlbum.updatedLabel, referenceIso).label}</span>
              </div>
            </section>
            <div className="cp-photo-grid cp-photo-library-grid">
              {albumPhotos.map((photo) => (
                historyTools.card("photos", photo, <button
                  key={photo.id}
                  data-list-item={photo.id}
                  type="button"
                  className={`cp-photo-grid-item ${getToneClass(photo.tone)}`}
                  aria-label={photo.title}
                  onClick={() => setSelectedPhotoId(photo.id)}
                >
                  <PhotoPreviewIcon icon={photo.previewIcon} />
                </button>)
              ))}
            </div>
          </div>
        )}

        {payload && selectedPhoto && (
          <div className="cp-photos-scroll"
            onPointerDown={startPhotoSwipe}
            onPointerMove={movePhotoSwipe}
            onPointerUp={finishPhotoSwipe}
            onPointerCancel={() => { photoSwipe.current = null; }}
            onLostPointerCapture={() => { photoSwipe.current = null; }}>
            <article className="cp-photo-detail">
              <div {...historyTools.hold("photos", selectedPhoto.id)} className={`cp-photo-detail-frame ${getToneClass(selectedPhoto.tone)}`}>
                <PhotoPreviewIcon icon={selectedPhoto.previewIcon} large />
              </div>
              <div className="cp-photo-detail-meta">
                <div className="cp-photo-detail-kicker">{photoDates.get(selectedPhoto.id)?.label ?? selectedPhoto.shotAtLabel}</div>
                <h3><CheckPhoneBilingualText text={selectedPhoto.title} tone="photos" /></h3>
                <div className="cp-photo-detail-chips">
                  <span className="cp-photo-detail-location">{selectedPhoto.locationLabel}</span>
                  <span>{selectedAlbum?.title ?? "照片"}</span>
                </div>
                <p><CheckPhoneBilingualText text={selectedPhoto.description} tone="photos" /></p>
              </div>
            </article>
          </div>
        )}
      </div>
      {payload && !selectedAlbum && !selectedPhoto && (
        <nav className="cp-photo-library-nav" aria-label="相册分区">
          {([
            { id: "recent", label: "图库", Icon: Images },
            { id: "albums", label: "相簿", Icon: LibraryBig },
            { id: "featured", label: "精选", Icon: Sparkles },
          ] as const).map(({ id, label, Icon }) => (
            <button key={id} type="button" aria-pressed={homeSection === id} onClick={() => setHomeSection(id)}>
              <Icon size={21} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </nav>
      )}
      {historyTools.panel}
      {confirmClearOpen && (
        <ConfirmDialog
          title="清空相册内容？"
          message="确认后会清空当前相册缓存。之后重新刷新时，不会再带入旧相册内容。"
          variant="danger"
          confirmLabel="确认清空"
          cancelLabel="取消"
          onConfirm={handleClear}
          onCancel={() => setConfirmClearOpen(false)}
        />
      )}
    </div>
  );
}
