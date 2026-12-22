'use client';

import {useEffect, useId, useRef, useState} from 'react';
import {ChevronDown, Check} from 'lucide-react';
import {readModelList} from '@/lib/model-list-cache';

export function ModelCombobox({apiId, value, onChange, compact=false, grouped=false}: {
    apiId: string;
    value: string;
    onChange: (id: string) => void;
    compact?: boolean;
    grouped?: boolean;
}) {
    const [draft, setDraft] = useState(value);
    const [models, setModels] = useState(() => readModelList(apiId));
    const [open, setOpen] = useState(false);
    const [all, setAll] = useState(false);
    const [active, setActive] = useState(-1);
    const root = useRef<HTMLDivElement>(null);
    const id = useId();

    useEffect(() => {
        setDraft(value);
        setOpen(false);
        setActive(-1);
    }, [apiId, value]);

    useEffect(() => {
        const refresh = () => setModels(readModelList(apiId));
        refresh();
        window.addEventListener('model-list-updated', refresh);
        return () => window.removeEventListener('model-list-updated', refresh);
    }, [apiId]);

    const query = draft.trim();
    const matches = models.filter(model => model.toLowerCase().includes(query.toLowerCase()));
    const filtered = all ? models : matches;
    const commit = (raw: string) => {
        const next = raw.trim() || value;
        if (next !== value) onChange(next);
        setDraft(next);
        setOpen(false);
        setActive(-1);
    };

    // Do not replace the configured ID with a partial search when leaving the field.
    useEffect(() => {
        if (!open) return;
        const leave = (event: Event) => {
            if (root.current?.contains(event.target as Node)) return;
            commit(matches.length && !matches.includes(query) ? value : query);
        };
        document.addEventListener('pointerdown', leave, true);
        document.addEventListener('focusin', leave, true);
        return () => {
            document.removeEventListener('pointerdown', leave, true);
            document.removeEventListener('focusin', leave, true);
        };
    });

    return <div ref={root} className={'model-combobox'+(compact?' is-compact':'')}>
        <div className="model-combobox-field">
            <input className="ui-input" role="combobox" aria-label="模型 ID 或搜索关键词"
                aria-expanded={open && (!grouped || filtered.length > 0)} aria-controls={id}
                aria-describedby={grouped && open && !filtered.length ? id+"-hint" : undefined} aria-autocomplete="list"
                aria-activedescendant={active>=0 ? `${id}-${active}` : undefined}
                value={draft} placeholder="输入模型 ID 或关键词"
                onFocus={() => {setAll(true); setOpen(true);}}
                onChange={e => {setDraft(e.target.value); setAll(false); setOpen(true); setActive(-1);}}
                onKeyDown={e => {
                    if (e.nativeEvent.isComposing) return;
                    if (e.key==='Escape') commit(value);
                    if (e.key==='ArrowDown' || e.key==='ArrowUp') {
                        e.preventDefault();
                        setOpen(true);
                        setActive(i => Math.min(filtered.length-1, Math.max(0, i+(e.key==='ArrowDown'?1:-1))));
                    }
                    if (e.key==='Enter') {
                        e.preventDefault();
                        commit(filtered[active] ?? query);
                    }
                }}/>
            <button type="button" aria-label="展开全部模型" aria-expanded={open} onClick={() => {
                setOpen(!(open && all)); setAll(true); setActive(-1);
            }}><ChevronDown size={16}/></button>
        </div>
        {grouped && open && !filtered.length && <p id={id+"-hint"} className="settings-model-hint" role="status">
            {models.length ? "没有匹配项。可直接输入完整的模型 ID。" : "可直接输入模型 ID，或从下方拉取模型列表。"}
        </p>}
        {open && (!grouped || filtered.length > 0) && <div className="model-combobox-options" id={id} role="listbox">
            {filtered.length ? filtered.map((model,index) =>
                <button type="button" role="option" aria-selected={model===value} id={`${id}-${index}`}
                    key={model} className={index===active?'is-active':''} onClick={() => commit(model)}>
                    <span>{model}</span>{model===value && <Check size={14}/>}
                </button>
            ) : <p>{models.length?'没有匹配项，可直接输入完整模型 ID':'尚未拉取模型，可直接输入模型 ID'}</p>}
        </div>}
    </div>;
}
