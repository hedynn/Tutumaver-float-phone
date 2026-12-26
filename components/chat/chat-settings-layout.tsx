"use client";

import { Children, type ComponentProps, type ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { NativeSettingsContext, useIOSControls, useNativeSettings } from "@/lib/system-style";
import { PageShell } from "@/components/ui/page-shell";
import { SettingsGroup } from "@/components/ui/settings-group";

export function ChatSettingsShell({ className, ...props }: ComponentProps<typeof PageShell>) {
    const ios = useIOSControls();
    return (
        <NativeSettingsContext.Provider value={ios}>
            <PageShell {...props} systemSettings
                backContent={ios ? <><ChevronLeft size={23} /><span>返回</span></> : undefined}
                className={ios ? `ios-settings ${className ?? ""}` : className} />
        </NativeSettingsContext.Provider>
    );
}

export function ChatSettingsMenu({ className, children }: { className: string; children: ReactNode }) {
    const ios = useNativeSettings();
    return <div className={ios ? `${className} native-settings-detail` : className}>{children}</div>;
}

// Keep the original single card in default mode, with named sections in iOS.
export function ChatSettingsCluster({ children }: { children: ReactNode }) {
    return useNativeSettings() ? <>{children}</> : <div className="menu-group">{children}</div>;
}

export function ChatSettingsGroup({ title, children, split, className }: { title: string; className?: string; children: ReactNode; split?: boolean }) {
    const ios = useNativeSettings();
    const listClass = className ? `menu-group ${className}` : "menu-group";
    if (!ios) return split ? <>{children}</> : <div className={listClass}>{children}</div>;
    if (!Children.toArray(children).length) return null;
    return <SettingsGroup title={title} listClassName={listClass}>{children}</SettingsGroup>;
}
