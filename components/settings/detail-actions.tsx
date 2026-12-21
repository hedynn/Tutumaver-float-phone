import { Copy, Download, RotateCcw } from "lucide-react";

type DetailActionsProps = {
    label: string;
    onCopy?: () => void;
    onExport: () => void;
    onReset?: () => void;
};

export function DetailActions(props: DetailActionsProps) {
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
            {props.onReset && (
                <button type="button" aria-label="重置默认" onClick={props.onReset}>
                    <RotateCcw size={17} />
                </button>
            )}
        </span>
    );
}
