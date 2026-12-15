"use client";

import { useState, type ReactNode } from "react";
import { InterviewMagazineApp } from "@/components/interview/interview-magazine-app";
import { QuestionBoxApp } from "@/components/question-box/question-box-app";

type PaneProps = { visible: boolean; onClose: () => void; onNotice?: (text: string) => void };

export function QuestionBoxPane({ visible, onClose, onNotice }: PaneProps) {
  const [retained, setRetained] = useState(false);
  if (!visible && !retained) return null;
  return (
    <section className="phone-app-pane" style={visible ? undefined : { display: "none" }} inert={!visible}>
      <QuestionBoxApp isActive={visible} onClose={onClose} onNotice={onNotice} onGenerationStateChange={setRetained} />
    </section>
  );
}

export function InterviewMagazinePane({ visible, onClose }: PaneProps) {
  const [retained, setRetained] = useState(false);
  if (!visible && !retained) return null;
  return (
    <section className="phone-app-pane" style={visible ? undefined : { display: "none" }} inert={!visible}>
      <InterviewMagazineApp isActive={visible} onClose={onClose} onGenerationStateChange={setRetained} />
    </section>
  );
}

/** Keep pending work or an unsaved generated result mounted, never the idle app. */
export function RetainedGenerationPane({ visible, render }: {
  visible: boolean;
  render: (onGenerationStateChange: (retain: boolean) => void) => ReactNode;
}) {
  const [retained, setRetained] = useState(false);
  if (!visible && !retained) return null;
  return <section className="phone-app-pane" style={visible ? undefined : { display: "none" }} inert={!visible}>
    {render(setRetained)}
  </section>;
}
