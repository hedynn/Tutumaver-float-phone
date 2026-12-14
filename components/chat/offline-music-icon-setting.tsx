'use client';

import {useEffect, useRef, useState, type CSSProperties} from 'react';
import {Music2} from 'lucide-react';
import {defaultOfflineMusicIcon, loadOfflineMusicIcon, saveOfflineMusicIcon, type OfflineMusicTheme} from '@/lib/offline-music-icon';
import {saveChatImageToIndexedDB} from '@/lib/chat-asset-storage';
import {BINDING_ACCENTS} from '@/lib/ui-accent-colors';

const themes = [{id: 'day', label: '日间'}, {id: 'night', label: '夜间'}] as const;

function readCustomizedIcons() {
    return {
        day: loadOfflineMusicIcon('day') !== defaultOfflineMusicIcon('day'),
        night: loadOfflineMusicIcon('night') !== defaultOfflineMusicIcon('night'),
    };
}

export function OfflineMusicIconSetting() {
    const input = useRef<HTMLInputElement>(null);
    const theme = useRef<OfflineMusicTheme>('day');
    const [customized, setCustomized] = useState(readCustomizedIcons);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const usingDefaults = !customized.day && !customized.night;

    useEffect(() => {
        const refresh = () => setCustomized(readCustomizedIcons());
        refresh();
        window.addEventListener('offline-music-icon-updated', refresh);
        return () => window.removeEventListener('offline-music-icon-updated', refresh);
    }, []);

    const restore = () => {
        if (saving || usingDefaults) return;
        saveOfflineMusicIcon(undefined, 'day');
        saveOfflineMusicIcon(undefined, 'night');
        setError('');
    };

    return (
        <div className="menu-item offline-icon-setting">
            <span className="chat-info-icon" style={{'--icon-color': BINDING_ACCENTS.voice} as CSSProperties} aria-hidden="true">
                <Music2 size={22} strokeWidth={1.75} />
            </span>
            <div className="menu-label-group">
                <span className="menu-label">音乐悬浮图标</span>
                <span className="menu-desc">替换线下模式音乐悬浮图标</span>
                {error && <span role="alert" className="menu-desc">{error}</span>}
            </div>
            <div className="menu-right">
                <div className="chat-sound-mode" role="group" aria-label="音乐悬浮图标" aria-busy={saving}>
                    {themes.map(({id, label}) => (
                        <button key={id} type="button" title={`替换${label}图标`} aria-pressed={customized[id]} disabled={saving}
                            onClick={() => { theme.current = id; input.current?.click(); }}>
                            {label}
                        </button>
                    ))}
                    <button type="button" title="恢复日夜默认音乐图标" aria-pressed={usingDefaults} disabled={saving} onClick={restore}>
                        默认
                    </button>
                </div>
            </div>
            <input hidden ref={input} type="file" accept="image/*" onChange={async event => {
                const file = event.target.files?.[0];
                const selected = theme.current;
                event.target.value = '';
                if (!file || saving) return;
                setSaving(true);
                try {
                    if (file.size > 5 * 1024 * 1024) throw Error('请选择 5MB 内的图片');
                    saveOfflineMusicIcon('asset://' + await saveChatImageToIndexedDB(file), selected);
                    setError('');
                } catch (err) {
                    setError(err instanceof Error ? err.message : '保存失败');
                } finally {
                    setSaving(false);
                }
            }} />
        </div>
    );
}
