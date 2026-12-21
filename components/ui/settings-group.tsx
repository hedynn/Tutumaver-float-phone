"use client";

import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";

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

export function SettingsRow({ id, accessibleLabel, onClick, ...content }: RowContent & { id?: string; accessibleLabel?: string; onClick: () => void }) {
    return <button type="button" className="native-settings-row" data-list-item={id} aria-label={accessibleLabel} onClick={onClick}>
        <SettingsRowContent {...content} />
        <ChevronRight className="native-settings-chevron" size={16} strokeWidth={1.8} aria-hidden="true" />
    </button>;
}

export function SettingsControlRow({ control, ...content }: RowContent & { control: ReactNode }) {
    return <div className="native-settings-row">
        <SettingsRowContent {...content} />
        <span className="native-settings-control">{control}</span>
    </div>;
}
