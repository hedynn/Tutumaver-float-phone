"use client";

import type { ReactNode } from "react";
import { ChevronRight, Trash2 } from "lucide-react";

export function SettingsGroup({ title, trailing, children }: { title?: string; trailing?: ReactNode; children: ReactNode }) {
    return (
        <section className="native-settings-group">
            {(title || trailing) && <div className="native-settings-group-heading">
                {title && <h3>{title}</h3>}
                {trailing}
            </div>}
            <div className="native-settings-list">{children}</div>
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


/** A disclosure with a separate destructive target, never a button inside a button. */
export function SettingsRecordRow({ onOpen, onRemove, accessibleLabel, ...content }: RowContent & {
    onOpen: () => void;
    onRemove?: () => void;
    accessibleLabel: string;
}) {
    if (!onRemove) return <SettingsRow {...content} accessibleLabel={`编辑 ${accessibleLabel}`} onClick={onOpen} />;
    return <div className="native-settings-record">
        <SettingsRow {...content} accessibleLabel={`编辑 ${accessibleLabel}`} onClick={onOpen} />
        <button type="button" className="native-settings-remove" aria-label={`删除 ${accessibleLabel}`} onClick={onRemove}>
            <Trash2 size={17} aria-hidden="true" />
        </button>
    </div>;
}
