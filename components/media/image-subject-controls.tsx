'use client';

import {useId} from 'react';

type ReferenceMode = 'solo' | 'duo';
type Subject = 'default' | 'solo' | 'duo' | 'scene';

type Props = {
    characterId?: string;
    nai?: boolean;
    busy: boolean;
    includeUser: boolean;
    omitCharacter: boolean;
    mode: ReferenceMode;
    onUser: (value: boolean) => void;
    onOmit: (value: boolean) => void;
    onMode: (value: ReferenceMode) => void;
};

export function ImageSubjectControls({characterId, nai, busy, includeUser, omitCharacter, mode, onUser, onOmit, onMode}: Props) {
    const groupName = useId();
    const hintId = useId();
    const selected: Subject = omitCharacter ? 'scene' : includeUser ? (characterId && mode === 'duo' ? 'duo' : 'solo') : 'default';
    const options: {value: Subject; label: string; hint: string}[] = [
        {
            value: 'default',
            label: characterId ? '仅当前角色' : '按画面描述',
            hint: characterId ? '沿用当前角色的外貌与参考图，不加入 User。' : '仅按画面描述生成，不额外添加人物参考。',
        },
        {value: 'solo', label: '仅 User', hint: '使用 User 的外貌提示词和参考图，不加入角色。'},
        ...(characterId ? [{value: 'duo' as const, label: '角色与User', hint: '两人分别使用各自的外貌提示词和参考图。'}] : []),
        {value: 'scene', label: '路人／场景', hint: '不使用 User 或角色的参考，按画面描述生成。'},
    ];
    const textOnly = nai && (selected === 'solo' || selected === 'duo' || (selected === 'default' && characterId));
    const change = (value: Subject) => {
        if (busy) return;
        const usesUser = value === 'solo' || value === 'duo';
        if (usesUser) onMode(value);
        onUser(usesUser);
        onOmit(value === 'scene');
    };

    return (
        <fieldset className="ti-subject-controls" disabled={busy} aria-describedby={hintId}>
            <legend className="ti-subject-heading">画面人物</legend>
            {options.map(({value, label}) => (
                <label key={value} className="ti-subject-option">
                    <input type="radio" name={groupName} value={value} checked={selected === value} onChange={() => change(value)} />
                    <span>{label}</span>
                </label>
            ))}
            <small id={hintId} className="ti-subject-hint">{textOnly ? 'NAI 仅使用所选人物的外貌提示词，不上传参考图。' : options.find(option => option.value === selected)?.hint}</small>
        </fieldset>
    );
}
