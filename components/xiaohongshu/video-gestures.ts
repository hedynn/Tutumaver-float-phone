import type { RefObject, TouchEvent, WheelEvent } from "react";

type Direction = "previous" | "next";

export function createVideoGestures({
  activeNoteIsVideo, videoCommentsOpen, getSiblingVideo, settleVideoDrag,
  setVideoDragSettling, setVideoDragDirection, setVideoDragOffset,
  videoSwipeStartRef, videoLastWheelAtRef, videoSettleTimerRef,
}: {
  activeNoteIsVideo: boolean;
  videoCommentsOpen: boolean;
  getSiblingVideo: (direction: Direction) => { id: string } | null | undefined;
  settleVideoDrag: (id?: string) => void;
  setVideoDragSettling: (value: boolean) => void;
  setVideoDragDirection: (direction: Direction | null) => void;
  setVideoDragOffset: (value: number) => void;
  videoSwipeStartRef: RefObject<{ x: number; y: number } | null>;
  videoLastWheelAtRef: RefObject<number>;
  videoSettleTimerRef: RefObject<number | null>;
}) {
  function animateSiblingVideo(direction: "previous" | "next"): boolean {
    if (!activeNoteIsVideo || videoCommentsOpen) return false;
    const nextVideo = getSiblingVideo(direction);
    if (!nextVideo) return false;
    setVideoDragSettling(true);
    setVideoDragDirection(direction);
    setVideoDragOffset(direction === "next" ? -window.innerHeight : window.innerHeight);
    settleVideoDrag(nextVideo.id);
    return true;
  }

  function handleVideoWheel(event: WheelEvent<HTMLDivElement>) {
    if (videoCommentsOpen) return;
    const absY = Math.abs(event.deltaY);
    if (absY < 42 || absY < Math.abs(event.deltaX)) return;
    event.preventDefault();
    const now = Date.now();
    if (now - videoLastWheelAtRef.current < 520) return;
    videoLastWheelAtRef.current = now;
    animateSiblingVideo(event.deltaY > 0 ? "next" : "previous");
  }

  function handleVideoTouchStart(event: TouchEvent<HTMLDivElement>) {
    if (videoCommentsOpen) return;
    if (videoSettleTimerRef.current !== null) {
      window.clearTimeout(videoSettleTimerRef.current);
      videoSettleTimerRef.current = null;
    }
    setVideoDragSettling(false);
    setVideoDragOffset(0);
    setVideoDragDirection(null);
    const touch = event.touches[0];
    videoSwipeStartRef.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
  }

  function handleVideoTouchMove(event: TouchEvent<HTMLDivElement>) {
    if (videoCommentsOpen) return;
    const start = videoSwipeStartRef.current;
    const touch = event.touches[0];
    if (!start || !touch) return;
    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;
    const absY = Math.abs(deltaY);
    if (absY < 2 || absY < Math.abs(deltaX) * 1.12) return;
    const direction = deltaY < 0 ? "next" : "previous";
    const nextVideo = getSiblingVideo(direction);
    if (!nextVideo) {
      setVideoDragOffset(0);
      setVideoDragDirection(null);
      return;
    }
    event.preventDefault();
    setVideoDragSettling(false);
    setVideoDragDirection(direction);
    setVideoDragOffset(deltaY);
  }

  function handleVideoTouchEnd(event: TouchEvent<HTMLDivElement>) {
    if (videoCommentsOpen) return;
    const start = videoSwipeStartRef.current;
    videoSwipeStartRef.current = null;
    const touch = event.changedTouches[0];
    if (!start || !touch) return;
    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;
    const absY = Math.abs(deltaY);
    if (absY < 56 || absY < Math.abs(deltaX) * 1.15) {
      setVideoDragSettling(true);
      setVideoDragOffset(0);
      settleVideoDrag();
      return;
    }
    const direction = deltaY < 0 ? "next" : "previous";
    const nextVideo = getSiblingVideo(direction);
    if (!nextVideo) {
      setVideoDragSettling(true);
      setVideoDragOffset(0);
      settleVideoDrag();
      return;
    }
    setVideoDragSettling(true);
    setVideoDragDirection(direction);
    setVideoDragOffset(direction === "next" ? -window.innerHeight : window.innerHeight);
    settleVideoDrag(nextVideo.id);
  }

  return { handleVideoWheel, handleVideoTouchStart, handleVideoTouchMove, handleVideoTouchEnd };
}
