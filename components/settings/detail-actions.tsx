import { useNativeSettings } from "@/lib/system-style";
import { Copy, Download, RotateCcw, Trash2 } from "lucide-react";

type DetailActionsProps = {
    label: string;
    onCopy?: () => void;
    onExport: () => void;
} & ({ onReset: () => void } | { onDelete: () => void });

export function DetailActions(props: DetailActionsProps) {
    const ios = useNativeSettings();
    const { label, onCopy, onExport } = props;
    return (
        <span className="settings-detail-actions">
            {onCopy && (
                <button type="button" aria-label={`复制${label}`} onClick={onCopy}>
                    <Copy size={17} />
                </button>
            )}
            <button type="button" aria-label={`导出${label}`} onClick={onExport}>
                <Download size={17} />
            </button>
            {"onReset" in props ? (
                <button type="button" aria-label="重置默认" onClick={props.onReset}>
                    <RotateCcw size={17} />
                </button>
            ) : !ios && (
                <button type="button" aria-label={`删除${label}`} className="settings-detail-delete" onClick={props.onDelete}>
                    <Trash2 size={17} />
                </button>
            )}
        </span>
    );
}
