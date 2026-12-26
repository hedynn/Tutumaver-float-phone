"use client";
import { useNativeSettings } from "@/lib/system-style";

import type { ReactNode } from "react";
import { SwipeActionRow, useSwipeActions } from "./swipe-actions";
import { ChevronRight } from "lucide-react";

export function SettingsGroup({ title, trailing, listClassName, children }: { listClassName?: string; title?: string; trailing?: ReactNode; children: ReactNode }) {
    return (
        <section className="native-settings-group">
            {(title || trailing) && <div className="native-settings-group-heading">
                {title && <h3>{title}</h3>}
                {trailing}
            </div>}
            <div className={listClassName ? `native-settings-list ${listClassName}` : "native-settings-list"}>{children}</div>
        </section>
    );
}

type RowContent = {
    icon?: ReactNode;
    label: ReactNode;
    description?: string;
    value?: ReactNode;
};

function SettingsRowContent({ icon, label, description, value }: RowContent) {
    return <>
        {icon && <span className="native-settings-icon" aria-hidden="true">{icon}</span>}
        <span className="native-settings-copy">
            <span className="native-settings-label">{label}</span>
            {description && <span className="native-settings-description">{description}</span>}
        </span>
        {value != null && <span className="native-settings-value">{value}</span>}
    </>;
}

export function SettingsRow({ id, accessibleLabel, onClick, variant, ...content }: RowContent & { id?: string; accessibleLabel?: string; variant?: "profile"; onClick: () => void }) {
    return <button type="button" className="native-settings-row" data-list-item={id} data-variant={variant} aria-label={accessibleLabel} onClick={onClick}>
        <SettingsRowContent {...content} />
        <ChevronRight className="native-settings-chevron" size={16} strokeWidth={1.8} aria-hidden="true" />
    </button>;
}

export function SettingsControlRow({ control, ...content }: RowContent & { control?: ReactNode }) {
    return <div className="native-settings-row">
        <SettingsRowContent {...content} />
        {control != null && <span className="native-settings-control">{control}</span>}
    </div>;
}


/** Reuse the existing horizontal gesture. A swipe never commits deletion. */
export function SettingsSwipeRow({ children, onRemove, label }: {
    children: ReactNode;
    onRemove?: () => void;
    label: string;
}) {
    const native = useNativeSettings();
    if (!native || !onRemove) return <>{children}</>;
    return <RemovableRow label={label} onRemove={onRemove}>{children}</RemovableRow>;
}

function RemovableRow({ children, onRemove, label }: {
    children: ReactNode;
    onRemove: () => void;
    label: string;
}) {
    const swipe = useSwipeActions(76, { dismissible: true });
    const remove = () => { swipe.close(); onRemove(); };
    return <div className="native-settings-record"
        onKeyDown={event => {
            if (event.key === "Escape") swipe.close();
            if (event.key === "Delete" && !event.repeat && (event.target as HTMLElement).matches(".native-settings-row,button[aria-pressed]")) {
                event.preventDefault();
                remove();
            }
        }}>
        <SwipeActionRow id="record" controller={swipe} actions={
            <button type="button" className="ui-swipe-action" data-variant="delete"
                aria-label={`删除${label}`} onClick={remove}>删除</button>
        }>
            <div className="settings-swipe-face" onClickCapture={event => {
                if (!swipe.openId) return;
                event.preventDefault();
                event.stopPropagation();
                swipe.close();
            }}>
                {children}
            </div>
        </SwipeActionRow>
    </div>;
}

export function SettingsRecordRow({ onOpen, onRemove, accessibleLabel, ...content }: RowContent & {
    onOpen: () => void;
    onRemove?: () => void;
    accessibleLabel: string;
}) {
    return <SettingsSwipeRow label={accessibleLabel} onRemove={onRemove}>
        <SettingsRow {...content} accessibleLabel={`编辑 ${accessibleLabel}`} onClick={onOpen} />
    </SettingsSwipeRow>;
}
