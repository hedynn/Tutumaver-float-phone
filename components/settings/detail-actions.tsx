import { Copy, Download, RotateCcw, Trash2 } from "lucide-react";

type DetailActionsProps = {
    label: string;
    onCopy?: () => void;
    onExport: () => void;
} & ({ onReset: () => void } | { onDelete: () => void });

export function DetailActions(props: DetailActionsProps) {
    const { label, onCopy, onExport } = props;
    return (
        <span className="settings-detail-actions">
            {onCopy && (
                <button type="button" aria-label={`复制${label}`} onClick={onCopy}>
                    <Copy size={20} strokeWidth={1.8} />
                </button>
            )}
            <button type="button" aria-label={`导出${label}`} onClick={onExport}>
                <Download size={20} strokeWidth={1.8} />
            </button>
            {"onReset" in props ? (
                <button type="button" aria-label="重置默认" onClick={props.onReset}>
                    <RotateCcw size={20} strokeWidth={1.8} />
                </button>
            ) : (
                <button type="button" aria-label={`删除${label}`} className="settings-detail-delete" onClick={props.onDelete}>
                    <Trash2 size={20} strokeWidth={1.8} />
                </button>
            )}
        </span>
    );
}
